import React from 'react';
import {View, StyleSheet} from 'react-native';
import {Text} from './ScaledText';
import {ColorTheme} from '../theme/colors';
import {radius} from '../theme/design';
import {formatRelativeTime} from '../utils/weatherFreshness';

interface Props {
  themeColors: ColorTheme;
  isDark: boolean;
  sourceName: string;
  lastUpdated?: Date;
}

export function AttributionFooter({themeColors, sourceName, lastUpdated}: Props) {
  return (
    <View style={[styles.container, {backgroundColor: themeColors.fillTertiary}]}>
      <Text style={[styles.text, {color: themeColors.textTertiary}]}>
        {sourceName}
        {lastUpdated ? ` · Updated ${formatRelativeTime(lastUpdated)}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {alignItems: 'center', borderRadius: radius.md, paddingHorizontal: 16, paddingVertical: 10, marginTop: 12},
  text: {fontSize: 12},
});
