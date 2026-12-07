import React, {useState} from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  type ViewStyle,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';

import {
  describeLegend,
  radarLegendFor,
  type RadarLegend as RadarLegendData,
} from '../utils/radarLegend';
import {getGlassPillStyle} from '../theme/design';
import {ColorTheme} from '../theme/colors';

interface RadarLegendProps {
  themeColors: ColorTheme;
  overlayMode: 'radar' | 'satellite';
  providerId?: string | null;
  precipType?: 'rain' | 'snow';
  /** Label for the frame on screen, e.g. "2:40 PM" or "Now". */
  frameLabel?: string;
}

/** Collapsed swatch strip: a readable preview of the colour ramp. */
function SwatchStrip({
  legend,
  style,
}: {
  legend: RadarLegendData;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.swatchStrip, style]}>
      {legend.bands.map((band) => (
        <View
          key={band.label}
          style={[styles.swatch, {backgroundColor: band.color}]}
        />
      ))}
    </View>
  );
}

/**
 * Collapsible map legend.
 *
 * Radar colours are provider-defined and meaningless without a key, but a full
 * legend permanently parked on the map costs screen space on every other
 * glance. Collapsed it is one glass chip showing the colour ramp; tapping it
 * opens the bands, their units and the frame timestamp.
 */
export function RadarLegend({
  themeColors,
  overlayMode,
  providerId,
  precipType = 'rain',
  frameLabel,
}: RadarLegendProps) {
  const [expanded, setExpanded] = useState(false);

  const legend = radarLegendFor({overlayMode, providerId, precipType});
  if (!legend) return null;

  const timestampSuffix = frameLabel ? ` Showing ${frameLabel}.` : '';

  return (
    <View
      style={[
        styles.container,
        getGlassPillStyle(themeColors),
        expanded && {paddingBottom: 10},
      ]}
      accessibilityLabel={describeLegend(legend) + timestampSuffix}>
      <TouchableOpacity
        onPress={() => setExpanded((previous) => !previous)}
        accessibilityRole="button"
        accessibilityState={{expanded}}
        accessibilityLabel={
          expanded
            ? `Hide ${legend.title} legend`
            : `Show ${legend.title} legend, ${legend.unit}`
        }
        activeOpacity={0.75}
        style={styles.header}>
        <Icon
          name="palette-outline"
          size={12}
          color={themeColors.textTertiary}
        />
        <Text
          style={[styles.title, {color: themeColors.textSecondary}]}
          numberOfLines={1}>
          {legend.title} · {legend.unit}
        </Text>
        <SwatchStrip legend={legend} style={styles.headerSwatch} />
        <Icon
          name={expanded ? 'chevron-down' : 'chevron-up'}
          size={14}
          color={themeColors.textTertiary}
        />
      </TouchableOpacity>

      {expanded && (
        <View style={styles.body}>
          <SwatchStrip legend={legend} />
          <View style={styles.bandLabels}>
            {legend.bands.map((band) => (
              <Text
                key={band.label}
                style={[
                  styles.bandLabel,
                  {color: themeColors.textTertiary},
                ]}>
                {band.label}
              </Text>
            ))}
          </View>
          <Text
            style={[styles.description, {color: themeColors.textTertiary}]}>
            {legend.description}
          </Text>
          {frameLabel && (
            <Text
              style={[styles.description, {color: themeColors.textTertiary}]}>
              Frame: {frameLabel}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 260,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: 11,
    fontWeight: '600',
    marginLeft: 5,
  },
  swatchStrip: {
    flexDirection: 'row',
    height: 8,
    borderRadius: 3,
    overflow: 'hidden',
    flexGrow: 1,
  },
  headerSwatch: {
    flexDirection: 'row',
    height: 6,
    width: 48,
    borderRadius: 3,
    overflow: 'hidden',
    marginHorizontal: 8,
  },
  swatch: {
    flex: 1,
  },
  body: {
    marginTop: 8,
  },
  bandLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 3,
  },
  bandLabel: {
    fontSize: 9,
    fontWeight: '500',
  },
  description: {
    fontSize: 10,
    lineHeight: 13,
    marginTop: 6,
  },
});
