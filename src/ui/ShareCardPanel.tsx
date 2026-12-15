import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View } from 'react-native';

import type { LatLng } from '../domain/geo';
import {
  buildShareCard,
  DEFAULT_INCLUDE_ROUTE_MAP,
  hasShareableRouteShape,
  SHARE_CARD_MAP_TOGGLE_LABEL,
  SHARE_CARD_PRIVACY_NOTE,
  type ShareCardInput,
} from '../product/share-card';
import { createShareCardExporter } from '../product/share-card-export';
import { createExpoShareCardGateway } from './expo-share-card-gateway';
import { ShareCard } from './ShareCard';
import { styles } from './styles';
import type { View as RNView } from 'react-native';

type Props = {
  input: Omit<ShareCardInput, 'includeRouteMap'>;
  /** Local route geometry for the optional map; never exported unless the toggle is on. */
  routePath: readonly LatLng[];
  onClose: () => void;
};

/**
 * Share surface (#42): preview of exactly what will be exported, the map toggle (OFF for every
 * share) with its privacy explanation, then the native share sheet. It holds no attempt data
 * writes: closing or cancelling leaves every result untouched.
 */
export function ShareCardPanel({ input, routePath, onClose }: Props) {
  // Mounted fresh for each share (the screen unmounts it on close), so the toggle always starts OFF.
  const [includeMap, setIncludeMap] = useState(DEFAULT_INCLUDE_ROUTE_MAP);
  const [sharing, setSharing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const cardRef = useRef<RNView | null>(null);
  const exporterRef = useRef<ReturnType<typeof createShareCardExporter> | null>(null);
  const getExporter = () => {
    exporterRef.current ??= createShareCardExporter(createExpoShareCardGateway(() => cardRef.current));
    return exporterRef.current;
  };
  const canShowMap = useMemo(() => hasShareableRouteShape(routePath), [routePath]);
  const model = useMemo(
    () => buildShareCard({ ...input, routePath, includeRouteMap: includeMap && canShowMap }),
    [input, routePath, includeMap, canShowMap],
  );

  useEffect(() => {
    // A new share surface: drop the image an earlier share left in the cache.
    createShareCardExporter(createExpoShareCardGateway(() => null)).cleanup();
  }, []);

  if (!model) {
    return null;
  }

  const onShare = async () => {
    setSharing(true);
    setMessage(null);
    try {
      const result = await getExporter().share();
      if (result.status === 'unavailable' || result.status === 'failed') {
        setMessage(result.message);
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <View accessibilityLabel="Share result">
      <Text style={styles.sectionLabel}>SHARE RESULT</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center' }}>
        <ShareCard ref={cardRef} model={model} />
      </ScrollView>
      {canShowMap ? (
        <View style={styles.statRow}>
          <Text style={styles.statLabel}>{SHARE_CARD_MAP_TOGGLE_LABEL}</Text>
          <Switch
            accessibilityLabel={SHARE_CARD_MAP_TOGGLE_LABEL}
            value={includeMap}
            onValueChange={setIncludeMap}
            disabled={sharing}
          />
        </View>
      ) : null}
      <Text style={styles.mutedText}>{SHARE_CARD_PRIVACY_NOTE}</Text>
      {message ? <Text style={styles.warningText}>{message}</Text> : null}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open the share sheet"
          disabled={sharing}
          onPress={() => void onShare()}
          style={[styles.button, styles.primaryButton, sharing ? styles.disabledButton : null]}
        >
          <Text style={styles.buttonText}>SHARE IMAGE</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close share preview"
          disabled={sharing}
          onPress={onClose}
          style={[styles.button, styles.secondaryButton]}
        >
          <Text style={styles.buttonText}>CLOSE</Text>
        </Pressable>
      </View>
    </View>
  );
}
