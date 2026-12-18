import { StyleSheet } from 'react-native';

import { colors } from './theme';

export const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  screenBody: {
    flex: 1,
  },
  content: {
    paddingTop: 56,
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  kicker: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  title: {
    color: colors.text,
    fontSize: 26,
    fontWeight: '700',
    marginBottom: 8,
  },
  editorMap: {
    flex: 1,
    minHeight: 240,
  },
  sectionLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginBottom: 12,
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 8,
  },
  mutedText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  warningText: {
    color: colors.caution,
    fontSize: 14,
    marginTop: 8,
    marginBottom: 8,
  },
  errorText: {
    color: colors.danger,
    fontSize: 14,
    marginTop: 8,
    marginBottom: 8,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  variantCardTitle: {
    flex: 1,
    marginBottom: 0,
  },
  variantSwatch: {
    width: 16,
    height: 16,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: colors.text,
  },
  cardMeta: {
    color: colors.textMuted,
    fontSize: 14,
  },
  actions: {
    gap: 12,
    marginTop: 16,
    marginBottom: 16,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  statLabel: {
    color: colors.textMuted,
    fontSize: 15,
  },
  statValue: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  mapSlot: {
    height: 260,
    marginBottom: 16,
  },
  selectedCard: {
    borderWidth: 1,
    borderColor: '#4fc3f7',
  },
  goldText: {
    color: colors.caution,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  deltaFaster: {
    color: '#7dcea0',
    fontSize: 15,
    fontWeight: '700',
  },
  deltaSlower: {
    color: colors.danger,
    fontSize: 15,
    fontWeight: '700',
  },
  deltaNeutral: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  splitHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  splitHeaderText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  splitBlock: {
    marginBottom: 12,
  },
  splitConnector: {
    color: colors.textMuted,
    fontSize: 14,
    marginBottom: 4,
  },
  statsViewRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16,
  },
  movementSection: {
    marginTop: 8,
    marginBottom: 16,
  },
  attemptMapPane: {
    height: 220,
    marginBottom: 8,
  },
  attemptMap: {
    flex: 1,
    minHeight: 200,
  },
  ghostChartPane: {
    flexGrow: 0,
  },
  waitRow: {
    minHeight: 48,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.surface,
  },
  waitDuration: {
    color: '#ffcc80',
    fontSize: 15,
    fontWeight: '700',
  },
  waitLocation: {
    color: colors.textSoft,
    fontSize: 14,
    marginLeft: 12,
    flexShrink: 1,
    textAlign: 'right',
  },
  waitComparisonMore: {
    color: colors.danger,
  },
  waitComparisonLess: {
    color: '#7dcea0',
  },
  explanationSection: {
    marginTop: 12,
    marginBottom: 8,
  },
  explanationRow: {
    minHeight: 48,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  explanationChildRow: {
    paddingLeft: 16,
    marginBottom: 4,
  },
  explanationDuration: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  explanationChildDuration: {
    color: colors.textSoft,
    fontSize: 14,
    fontWeight: '700',
  },
  explanationLabel: {
    color: colors.textSoft,
    fontSize: 15,
    marginLeft: 12,
    flexShrink: 1,
    textAlign: 'right',
  },
  explanationChildLabel: {
    color: colors.textMuted,
    fontSize: 13,
    marginLeft: 12,
    flexShrink: 1,
    textAlign: 'right',
  },
  statsSection: {
    marginTop: 8,
    marginBottom: 12,
  },
  trendSparkline: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 44,
    gap: 4,
    marginTop: 4,
    marginBottom: 8,
  },
  trendBarTrack: {
    flex: 1,
    height: 36,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  trendBar: {
    width: '72%',
    backgroundColor: '#4fc3f7',
    borderRadius: 2,
    minHeight: 4,
  },
  ghostChartSection: {
    marginBottom: 8,
  },
  ghostChartPlot: {
    height: 148,
    marginTop: 4,
    marginBottom: 8,
    backgroundColor: colors.surface,
    borderRadius: 10,
    overflow: 'hidden',
  },
  ghostChartPlotInner: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  ghostChartZeroLine: {
    position: 'absolute',
    height: 2,
    backgroundColor: colors.textSoft,
    opacity: 0.85,
  },
  ghostChartCrosshair: {
    position: 'absolute',
    width: 1,
    marginLeft: -0.5,
    backgroundColor: colors.text,
    opacity: 0.7,
  },
  ghostChartYLabel: {
    position: 'absolute',
    left: 4,
    width: 38,
  },
  ghostChartXLabel: {
    position: 'absolute',
  },
  ghostChartXLabelRight: {
    position: 'absolute',
  },
  ghostChartAxisText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  debugPanel: {
    marginTop: 8,
    marginBottom: 16,
    paddingTop: 8,
  },
  debugSampleCard: {
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.separator,
  },
  debugSampleNav: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
});
