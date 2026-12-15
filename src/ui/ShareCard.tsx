import { forwardRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';

import type { ShareCardModel } from '../product/share-card';

/** Fixed layout in dp. The export scales this exact view to 1080x1350 px (a 3:3.75 -> 4:5 portrait). */
export const SHARE_CARD_LAYOUT_WIDTH = 360;
export const SHARE_CARD_LAYOUT_HEIGHT = 450;

const MAP_SIZE = 150;
const MAP_PADDING = 8;

const TONE_COLOR = { faster: '#6fcf97', slower: '#eb7a7a', neutral: '#c5c8ce' } as const;

/**
 * The result card. This ONE component is both the on-screen preview and the source of the exported
 * PNG, so what the user previews is exactly what is shared. It renders only the card model.
 */
export const ShareCard = forwardRef<View, { model: ShareCardModel }>(function ShareCard({ model }, ref) {
  const points = model.routeMap?.points ?? [];
  const inner = MAP_SIZE - MAP_PADDING * 2;
  const mapPoints = points.map((point) => ({
    x: MAP_PADDING + point.x * inner,
    y: MAP_PADDING + point.y * inner,
  }));
  const first = mapPoints[0];
  const last = mapPoints[mapPoints.length - 1];
  return (
    <View ref={ref} collapsable={false} style={cardStyles.card} accessibilityLabel="Result card preview">
      <Text style={cardStyles.brand}>{model.brand.toUpperCase()}</Text>
      <View style={cardStyles.journeyBlock}>
        <Text style={cardStyles.journey} numberOfLines={2} adjustsFontSizeToFit>
          {model.journeyName}
        </Text>
        <Text style={cardStyles.mode}>{model.modeLabel}</Text>
        {model.partialLabel ? (
          <Text style={cardStyles.partial} numberOfLines={2}>
            {model.partialLabel}
          </Text>
        ) : null}
      </View>
      <View style={cardStyles.resultBlock}>
        <Text style={cardStyles.caption}>{model.timeCaption}</Text>
        <Text style={cardStyles.time} numberOfLines={1} adjustsFontSizeToFit>
          {model.timeText}
        </Text>
        {model.badge ? <Text style={cardStyles.badge}>{model.badge}</Text> : null}
        {model.comparison ? (
          <Text style={[cardStyles.comparison, { color: TONE_COLOR[model.comparison.tone] }]}>
            {model.comparison.text}
          </Text>
        ) : null}
        {model.rankText ? <Text style={cardStyles.secondary}>{model.rankText}</Text> : null}
        {model.segmentStats.map((stat) => (
          <Text key={stat} style={cardStyles.secondary}>
            {stat}
          </Text>
        ))}
      </View>
      <View style={cardStyles.footer}>
        <View style={cardStyles.mapSlot}>
          {mapPoints.length >= 2 ? (
            <Svg width={MAP_SIZE} height={MAP_SIZE} viewBox={`0 0 ${MAP_SIZE} ${MAP_SIZE}`}>
              <Polyline
                points={mapPoints.map((point) => `${point.x},${point.y}`).join(' ')}
                fill="none"
                stroke="#f5f5f5"
                strokeWidth={3}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {first ? <Circle cx={first.x} cy={first.y} r={4.5} fill="#6fcf97" /> : null}
              {last ? <Circle cx={last.x} cy={last.y} r={4.5} fill="#eb7a7a" /> : null}
            </Svg>
          ) : null}
        </View>
        {model.dateText ? <Text style={cardStyles.date}>{model.dateText}</Text> : null}
      </View>
    </View>
  );
});

const cardStyles = StyleSheet.create({
  card: {
    width: SHARE_CARD_LAYOUT_WIDTH,
    height: SHARE_CARD_LAYOUT_HEIGHT,
    backgroundColor: '#111111',
    paddingHorizontal: 28,
    paddingVertical: 28,
    justifyContent: 'space-between',
  },
  brand: { color: '#9aa0a6', fontSize: 13, fontWeight: '700', letterSpacing: 2 },
  journeyBlock: { gap: 4 },
  journey: { color: '#f5f5f5', fontSize: 30, fontWeight: '700' },
  mode: { color: '#c5c8ce', fontSize: 16 },
  partial: { color: '#e6c07b', fontSize: 16, fontWeight: '700', marginTop: 6 },
  resultBlock: { gap: 4 },
  caption: { color: '#9aa0a6', fontSize: 13, fontWeight: '700', letterSpacing: 1.6 },
  time: { color: '#f5f5f5', fontSize: 64, fontWeight: '800' },
  badge: { color: '#6fcf97', fontSize: 20, fontWeight: '800', letterSpacing: 1 },
  comparison: { fontSize: 20, fontWeight: '700' },
  secondary: { color: '#c5c8ce', fontSize: 16 },
  footer: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  mapSlot: { width: MAP_SIZE, height: MAP_SIZE },
  date: { color: '#9aa0a6', fontSize: 14, flexShrink: 1, textAlign: 'right', marginLeft: 12 },
});
