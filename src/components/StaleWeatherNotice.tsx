import React from 'react';
import {StyleSheet, View} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {Text} from './ScaledText';
import {ColorTheme} from '../theme/colors';
import {radius, withAlpha} from '../theme/design';
import {formatAge} from '../utils/weatherFreshness';

interface Props {
  themeColors: ColorTheme;
  /** Age of the payload on screen, in milliseconds. */
  ageMs: number;
  /** Why the payload could not be refreshed (defaults to a network message). */
  reason?: string;
}

/**
 * Shown above the cards when the data on screen is older than the user's
 * refresh cadence — the visible consequence of serving stale data instead of
 * an empty screen. Placement above the fold is deliberate: a timestamp in a
 * footer is not a stale indicator.
 */
export function StaleWeatherNotice({themeColors, ageMs, reason}: Props) {
  const age = formatAge(ageMs);
  return (
    <View
      accessible
      accessibilityLabel={`Showing saved weather from ${age}. ${reason ?? 'Could not refresh right now.'}`}
      style={[
        styles.container,
        {
          backgroundColor: withAlpha(themeColors.warning, 0.14),
          borderColor: withAlpha(themeColors.warning, 0.35),
        },
      ]}>
      <Icon name="clock-alert-outline" size={16} color={themeColors.warning} />
      <Text style={[styles.text, {color: themeColors.text}]}>
        <Text style={styles.strong}>Saved data</Text>
        {` · updated ${age}`}
        {reason ? ` · ${reason}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  text: {fontSize: 12, flexShrink: 1},
  strong: {fontWeight: '600'},
});
