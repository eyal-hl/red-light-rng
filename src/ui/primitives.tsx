import type { ReactNode, Ref } from 'react';
import {
  Dimensions,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import {
  LABEL_LETTER_SPACING,
  MIN_TOUCH_TARGET,
  ROOT_TABS,
  SCREEN_GUTTER,
  STATUS_TONES,
  TAB_BAR_HEIGHT,
  TABULAR_NUMS,
  colors,
  heroFontSizeFor,
  radii,
  resolveScreenInsets,
  spacing,
  statusAccessibilityLabel,
  typography,
  type RootTabId,
  type ScreenInsets,
  type StatusTone,
} from './theme';

/**
 * Red Light RNG 2.0 presentation primitives (issue #85, stage 0).
 *
 * Presentation only: no domain, persistence or tracking imports. Stages 1-6 compose screens from
 * these. Each pressable honours the 48dp minimum touch target and exposes accessibility role and
 * state; status is always icon + text, never colour alone.
 */

// ---------------------------------------------------------------------------------------------
// Insets / Screen
// ---------------------------------------------------------------------------------------------

/**
 * System-bar insets from RN core only (see `theme.ts`). Subscribes to window dimension changes via
 * `useWindowDimensions`, so rotation, fold and multi-window re-resolve the insets instead of a
 * mount-once memo. Resolution is cheap and pure, so it is recomputed per render.
 */
export function useScreenInsets(): ScreenInsets {
  const window = useWindowDimensions();
  return resolveScreenInsets({
    os: Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : 'other',
    statusBarHeight: StatusBar.currentHeight,
    screenHeight: Dimensions.get('screen').height,
    windowHeight: window.height,
  });
}

type ScreenProps = {
  children: ReactNode;
  /** Scrollable body (default). `false` for screens that lay out their own flex children. */
  scroll?: boolean;
  /** Sticky footer pinned above the bottom inset / tab bar (e.g. Done + Share). Never scrolls. */
  footer?: ReactNode;
  /** Bottom tab bar slot; when present the footer sits above it and the tab bar owns the inset. */
  tabBar?: ReactNode;
  /** Skip the top inset (a parent already applied it). */
  noTopInset?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Forwarded to the ScrollView so forms keep focused fields visible. */
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
  /** Lets a child gesture (a chart scrub) lock the page scroll; default on. */
  scrollEnabled?: boolean;
  /** Ref to the page ScrollView (programmatic scroll, e.g. drill-down to a card). */
  scrollRef?: Ref<ScrollView>;
  /** Sticky header above the scrolling body (carries the top inset), so Back never scrolls away. */
  header?: ReactNode;
  /** An external bottom tab bar already owns the bottom inset: skip the Screen's own allowance. */
  tabBarBelow?: boolean;
};

/** Dark full-screen container with top inset, optional sticky footer and tab bar. */
export function Screen({
  children,
  scroll = true,
  footer,
  tabBar,
  noTopInset = false,
  contentStyle,
  keyboardShouldPersistTaps = 'handled',
  scrollEnabled = true,
  scrollRef,
  header,
  tabBarBelow = false,
}: ScreenProps) {
  const insets = useScreenInsets();
  const bottomInset = tabBar || tabBarBelow ? 0 : insets.bottom;
  const topPadding = header ? spacing.sm : noTopInset ? spacing.lg : insets.top + spacing.lg;
  const body = scroll ? (
    <ScrollView
      ref={scrollRef}
      style={primitiveStyles.flex}
      nestedScrollEnabled
      scrollEnabled={scrollEnabled}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      contentContainerStyle={[
        primitiveStyles.screenContent,
        { paddingTop: topPadding },
        footer || tabBar ? null : { paddingBottom: spacing.xxxl + bottomInset },
        contentStyle,
      ]}
    >
      {children}
    </ScrollView>
  ) : (
    <View
      style={[
        primitiveStyles.flex,
        primitiveStyles.screenContent,
        { paddingTop: topPadding },
        contentStyle,
      ]}
    >
      {children}
    </View>
  );
  return (
    <View style={primitiveStyles.screen}>
      {header ? (
        <View
          style={[
            primitiveStyles.screenContent,
            { paddingTop: noTopInset ? spacing.lg : insets.top + spacing.lg },
          ]}
        >
          {header}
        </View>
      ) : null}
      {body}
      {footer ? (
        <View style={[primitiveStyles.footer, { paddingBottom: spacing.md + bottomInset }]}>{footer}</View>
      ) : null}
      {tabBar}
    </View>
  );
}

type ScreenHeaderProps = {
  title: string;
  /** Small uppercase line above the title (`RED LIGHT RNG`, `ARMED`). */
  kicker?: string;
  subtitle?: string;
  /** Contextual back for deeper screens (root screens use the tab bar instead). */
  onBack?: () => void;
  backLabel?: string;
  trailing?: ReactNode;
};

export function ScreenHeader({ title, kicker, subtitle, onBack, backLabel = 'Back', trailing }: ScreenHeaderProps) {
  return (
    <View style={primitiveStyles.header}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          onPress={onBack}
          hitSlop={8}
          style={primitiveStyles.backButton}
        >
          <Text style={primitiveStyles.backText}>‹ {backLabel}</Text>
        </Pressable>
      ) : null}
      {kicker ? <Text style={primitiveStyles.kicker}>{kicker.toUpperCase()}</Text> : null}
      <View style={primitiveStyles.headerTitleRow}>
        <Text accessibilityRole="header" style={primitiveStyles.headerTitle}>
          {title}
        </Text>
        {trailing}
      </View>
      {subtitle ? <Text style={primitiveStyles.headerSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Card / Row / SectionHeader
// ---------------------------------------------------------------------------------------------

type CardProps = {
  children: ReactNode;
  /** `raised` = #232323; `outlined` = transparent with separator; `accent` = green outline (record/PB). */
  variant?: 'default' | 'raised' | 'outlined' | 'accent' | 'caution';
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
};

/** Sparse, purposeful container. Pass `onPress` to make the whole card one 48dp+ target. */
export function Card({ children, variant = 'default', style, onPress, disabled, accessibilityLabel }: CardProps) {
  const variantStyle = cardVariantStyles[variant];
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled: disabled === true }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          primitiveStyles.card,
          variantStyle,
          pressed ? primitiveStyles.pressed : null,
          disabled ? primitiveStyles.disabled : null,
          style,
        ]}
      >
        {children}
      </Pressable>
    );
  }
  return (
    <View accessibilityLabel={accessibilityLabel} style={[primitiveStyles.card, variantStyle, style]}>
      {children}
    </View>
  );
}

type RowProps = {
  label: string;
  /** Right-aligned value; rendered with tabular numerals. */
  value?: string;
  /** Muted second line under the label. */
  detail?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  /** Draw the separator under the row (lists). */
  separator?: boolean;
  valueTone?: StatusTone;
  accessibilityLabel?: string;
};

/** One list/stat row: `label ........ value`. Pressable rows are at least 48dp tall. */
export function Row({
  label,
  value,
  detail,
  leading,
  trailing,
  onPress,
  disabled,
  separator = false,
  valueTone,
  accessibilityLabel,
}: RowProps) {
  const content = (
    <>
      {leading ? <View style={primitiveStyles.rowLeading}>{leading}</View> : null}
      <View style={primitiveStyles.rowBody}>
        <Text style={primitiveStyles.rowLabel}>{label}</Text>
        {detail ? <Text style={primitiveStyles.rowDetail}>{detail}</Text> : null}
      </View>
      {value != null ? (
        <Text
          style={[
            primitiveStyles.rowValue,
            valueTone ? { color: STATUS_TONES[valueTone].fg } : null,
          ]}
        >
          {value}
        </Text>
      ) : null}
      {trailing}
    </>
  );
  const containerStyle = [primitiveStyles.row, separator ? primitiveStyles.rowSeparator : null];
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? (value != null ? `${label}, ${value}` : label)}
        accessibilityState={{ disabled: disabled === true }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [containerStyle, pressed ? primitiveStyles.pressed : null, disabled ? primitiveStyles.disabled : null]}
      >
        {content}
      </Pressable>
    );
  }
  return (
    <View accessibilityLabel={accessibilityLabel} style={containerStyle}>
      {content}
    </View>
  );
}

export function SectionHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  return (
    <View style={primitiveStyles.sectionHeader}>
      <Text accessibilityRole="header" style={primitiveStyles.sectionTitle}>
        {title.toUpperCase()}
      </Text>
      {trailing}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------------------------

type ButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Extra state hint for screen readers (e.g. `Starting`). */
  accessibilityHint?: string;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** `large` is the dominant START-style button. */
  size?: 'regular' | 'large';
  /** `fill` stretches to the container (default); `inline` hugs content. */
  width?: 'fill' | 'inline';
};

function ButtonBase({
  label,
  onPress,
  disabled,
  accessibilityHint,
  accessibilityLabel,
  style,
  size = 'regular',
  width = 'fill',
  fill,
  textColor,
  border,
}: ButtonProps & { fill: string; textColor: string; border?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: disabled === true }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        primitiveStyles.button,
        size === 'large' ? primitiveStyles.buttonLarge : null,
        width === 'inline' ? primitiveStyles.buttonInline : null,
        { backgroundColor: fill },
        border ? { borderWidth: 1, borderColor: border } : null,
        pressed ? primitiveStyles.pressed : null,
        disabled ? primitiveStyles.disabled : null,
        style,
      ]}
    >
      <Text style={[primitiveStyles.buttonText, size === 'large' ? primitiveStyles.buttonTextLarge : null, { color: textColor }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The one dominant action of a screen (green fill, dark text). */
export function PrimaryButton(props: ButtonProps) {
  return <ButtonBase {...props} fill={colors.primary} textColor={colors.onPrimary} />;
}

/** Secondary action: raised surface with a separator outline. */
export function SecondaryButton(props: ButtonProps) {
  return <ButtonBase {...props} fill={colors.surfaceRaised} textColor={colors.text} border={colors.separator} />;
}

/** Destructive action (cancel run, delete, restore). Always pair with the existing confirmation. */
export function DangerButton(props: ButtonProps) {
  return <ButtonBase {...props} fill={colors.dangerFill} textColor={colors.text} />;
}

// ---------------------------------------------------------------------------------------------
// Chip / segmented selector
// ---------------------------------------------------------------------------------------------

type ChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
};

/** Filter / mode chip. Selected state is a green outline plus a check glyph, not colour alone. */
export function Chip({ label, selected, onPress, disabled, accessibilityLabel }: ChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled: disabled === true }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        primitiveStyles.chip,
        selected ? primitiveStyles.chipSelected : null,
        pressed ? primitiveStyles.pressed : null,
        disabled ? primitiveStyles.disabled : null,
      ]}
    >
      <Text style={[primitiveStyles.chipText, selected ? primitiveStyles.chipTextSelected : null]}>
        {selected ? '✓ ' : ''}
        {label}
      </Text>
    </Pressable>
  );
}

export type SegmentedOption<T extends string> = { id: T; label: string; accessibilityLabel?: string };

type SegmentedControlProps<T extends string> = {
  options: readonly SegmentedOption<T>[];
  selectedId: T;
  onSelect: (id: T) => void;
  disabled?: boolean;
  /** Names the group for screen readers (`History order`). */
  accessibilityLabel: string;
};

/** Single-select equal-width control (Chronological | Ranked, Full route | Segments). */
export function SegmentedControl<T extends string>({
  options,
  selectedId,
  onSelect,
  disabled,
  accessibilityLabel,
}: SegmentedControlProps<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={primitiveStyles.segmented}>
      {options.map((option) => {
        const selected = option.id === selectedId;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="radio"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected, disabled: disabled === true }}
            disabled={disabled}
            onPress={() => onSelect(option.id)}
            style={[primitiveStyles.segment, selected ? primitiveStyles.segmentSelected : null]}
          >
            <Text style={[primitiveStyles.segmentText, selected ? primitiveStyles.segmentTextSelected : null]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Wrapping row for `Chip`s. */
export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={primitiveStyles.chipRow}>{children}</View>;
}

// ---------------------------------------------------------------------------------------------
// StatValue / StatusBadge
// ---------------------------------------------------------------------------------------------

type StatValueProps = {
  value: string;
  label?: string;
  /** `hero` is allowed once per screen. */
  size?: 'hero' | 'display' | 'heading' | 'body';
  tone?: StatusTone;
  align?: 'left' | 'center';
  /** Spoken form when the visual value is ambiguous (`7 minutes 21 seconds`). */
  accessibilityLabel?: string;
};

/** A number/time with tabular numerals so digits never jitter. `hero` auto-shrinks long times. */
export function StatValue({ value, label, size = 'display', tone, align = 'left', accessibilityLabel }: StatValueProps) {
  const base = typography[size];
  const textStyle: TextStyle = {
    fontSize: size === 'hero' ? heroFontSizeFor(value) : base.fontSize,
    lineHeight: size === 'hero' ? Math.round(heroFontSizeFor(value) * 1.1) : base.lineHeight,
    fontWeight: base.fontWeight,
    fontVariant: [...TABULAR_NUMS],
    color: tone ? STATUS_TONES[tone].fg : colors.text,
    textAlign: align,
  };
  return (
    <View accessible accessibilityLabel={accessibilityLabel ?? (label ? `${label}, ${value}` : value)}>
      {label ? (
        <Text style={[primitiveStyles.statLabel, { textAlign: align }]} importantForAccessibility="no">
          {label.toUpperCase()}
        </Text>
      ) : null}
      <Text
        importantForAccessibility="no"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        style={textStyle}
      >
        {value}
      </Text>
    </View>
  );
}

type StatusBadgeProps = {
  tone: StatusTone;
  label: string;
  /** Override the default glyph for the tone. */
  icon?: string;
};

/** Pill with glyph + text. The glyph is decorative; the spoken label names the tone. */
export function StatusBadge({ tone, label, icon }: StatusBadgeProps) {
  const spec = STATUS_TONES[tone];
  return (
    <View
      accessible
      accessibilityLabel={statusAccessibilityLabel(tone, label)}
      style={[primitiveStyles.badge, { backgroundColor: spec.bg, borderColor: spec.fg }]}
    >
      <Text importantForAccessibility="no" style={[primitiveStyles.badgeIcon, { color: spec.fg }]}>
        {icon ?? spec.icon}
      </Text>
      <Text importantForAccessibility="no" style={[primitiveStyles.badgeText, { color: spec.fg }]}>
        {label}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Empty / Error / Loading states
// ---------------------------------------------------------------------------------------------

type StateBlockProps = {
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
};

/** Truthful "nothing here yet" block. An action is optional and must be a real, working one. */
export function EmptyState({ title, message, actionLabel, onAction }: StateBlockProps) {
  return (
    <Card variant="outlined" style={primitiveStyles.stateCard}>
      <Text accessibilityRole="header" style={primitiveStyles.stateTitle}>
        {title}
      </Text>
      {message ? <Text style={primitiveStyles.stateMessage}>{message}</Text> : null}
      {actionLabel && onAction ? <SecondaryButton label={actionLabel} onPress={onAction} width="inline" /> : null}
    </Card>
  );
}

/** Independent error block with Retry; must never cover or disable Back/Done. */
export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  retryLabel = 'Retry',
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <Card variant="outlined" style={[primitiveStyles.stateCard, { borderColor: colors.danger }]}>
      <StatusBadge tone="danger" label={title} />
      {message ? <Text style={primitiveStyles.stateMessage}>{message}</Text> : null}
      {onRetry ? <SecondaryButton label={retryLabel} onPress={onRetry} width="inline" /> : null}
    </Card>
  );
}

/** Inline, non-blocking loading line for independently loading sections. */
export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} style={primitiveStyles.loading}>
      <Text style={primitiveStyles.stateMessage}>{label}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// BottomTabBar (presentation only; stage 1 owns routing and visibility rules)
// ---------------------------------------------------------------------------------------------

type BottomTabBarProps = {
  activeTab: RootTabId;
  onSelect: (tab: RootTabId) => void;
  /** Disable switching (e.g. while a blocking confirmation is open). */
  disabled?: boolean;
};

/** Start | Journeys | Settings. Each tab is a full-height 48dp+ target with text label and glyph. */
export function BottomTabBar({ activeTab, onSelect, disabled }: BottomTabBarProps) {
  const insets = useScreenInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={[primitiveStyles.tabBar, { minHeight: TAB_BAR_HEIGHT + insets.bottom, paddingBottom: insets.bottom }]}
    >
      {ROOT_TABS.map((tab) => {
        const selected = tab.id === activeTab;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected, disabled: disabled === true }}
            disabled={disabled}
            onPress={() => onSelect(tab.id)}
            style={primitiveStyles.tab}
          >
            <Text importantForAccessibility="no" style={[primitiveStyles.tabIcon, selected ? primitiveStyles.tabSelected : null]}>
              {tab.icon}
            </Text>
            <Text style={[primitiveStyles.tabLabel, selected ? primitiveStyles.tabSelected : null]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// TextField
// ---------------------------------------------------------------------------------------------

/** Dark single-line input with a 48dp minimum height; always pass an `accessibilityLabel`. */
export function TextField({ style, ...props }: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor={colors.textMuted}
      {...props}
      style={[primitiveStyles.textField, props.editable === false ? primitiveStyles.disabled : null, style]}
    />
  );
}

// ---------------------------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------------------------

const cardVariantStyles: Record<NonNullable<CardProps['variant']>, ViewStyle> = {
  default: { backgroundColor: colors.surface, borderColor: colors.surface },
  raised: { backgroundColor: colors.surfaceRaised, borderColor: colors.surfaceRaised },
  outlined: { backgroundColor: 'transparent', borderColor: colors.separator },
  accent: { backgroundColor: colors.surface, borderColor: colors.primary },
  caution: { backgroundColor: colors.surface, borderColor: colors.caution },
};

const primitiveStyles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.bg },
  screenContent: { paddingHorizontal: SCREEN_GUTTER },
  footer: {
    paddingHorizontal: SCREEN_GUTTER,
    paddingTop: spacing.md,
    gap: spacing.sm,
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  header: { marginBottom: spacing.lg },
  textField: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.separator,
    backgroundColor: colors.surface,
    color: colors.text,
    paddingHorizontal: 14,
    ...typography.body,
  },
  backButton: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', alignSelf: 'flex-start' },
  backText: { color: colors.textMuted, ...typography.bodyStrong },
  kicker: {
    color: colors.textMuted,
    ...typography.label,
    letterSpacing: LABEL_LETTER_SPACING,
    marginBottom: spacing.xs,
  },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  headerTitle: { flex: 1, color: colors.text, ...typography.title },
  headerSubtitle: { color: colors.textSoft, ...typography.body, marginTop: spacing.xs },
  card: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.45 },
  row: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  rowSeparator: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator },
  rowLeading: { minWidth: 24, alignItems: 'center' },
  rowBody: { flex: 1 },
  rowLabel: { color: colors.text, ...typography.body },
  rowDetail: { color: colors.textMuted, ...typography.caption },
  rowValue: { color: colors.text, ...typography.bodyStrong, fontVariant: [...TABULAR_NUMS], flexShrink: 0 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  sectionTitle: { color: colors.textMuted, ...typography.label, letterSpacing: LABEL_LETTER_SPACING },
  button: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  buttonLarge: { minHeight: 72, borderRadius: radii.lg },
  buttonInline: { alignSelf: 'flex-start' },
  buttonText: { ...typography.button, letterSpacing: 0.4, textAlign: 'center' },
  buttonTextLarge: { fontSize: 22, lineHeight: 28, letterSpacing: 1.2 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  chip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.separator,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceRaised },
  chipText: { color: colors.textSoft, ...typography.bodyStrong },
  chipTextSelected: { color: colors.primary },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.separator,
    padding: spacing.xs,
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  segment: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET - 8,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  segmentSelected: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.primary },
  segmentText: { color: colors.textMuted, ...typography.bodyStrong, textAlign: 'center' },
  segmentTextSelected: { color: colors.text },
  statLabel: { color: colors.textMuted, ...typography.label, letterSpacing: LABEL_LETTER_SPACING, marginBottom: spacing.xs },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    minHeight: 28,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  badgeIcon: { ...typography.label, fontSize: 14 },
  badgeText: { ...typography.label, fontSize: 13, letterSpacing: 0.6 },
  stateCard: { gap: spacing.sm, alignItems: 'flex-start' },
  stateTitle: { color: colors.text, ...typography.heading },
  stateMessage: { color: colors.textSoft, ...typography.body },
  loading: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  tab: { flex: 1, minHeight: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center', gap: spacing.xxs },
  tabIcon: { color: colors.textMuted, fontSize: 18, lineHeight: 22 },
  tabLabel: { color: colors.textMuted, ...typography.label, letterSpacing: 0.4 },
  tabSelected: { color: colors.primary },
});
