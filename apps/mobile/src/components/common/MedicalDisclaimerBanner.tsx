import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { PERSISTENT_MEDICAL_DISCLAIMER_IT } from '@harukaizen/shared';
import { useThemeColors } from '../../stores/themeStore';

interface MedicalDisclaimerBannerProps {
  style?: StyleProp<ViewStyle>;
}

export function MedicalDisclaimerBanner({ style }: MedicalDisclaimerBannerProps) {
  const colors = useThemeColors();

  return (
    <View
      testID="medical-disclaimer-banner"
      accessibilityRole="text"
      style={[
        styles.banner,
        {
          backgroundColor: colors.surface,
          borderColor: colors.cardBorder,
        },
        style,
      ]}
    >
      <Text style={[styles.text, { color: colors.textMuted }]}>
        {PERSISTENT_MEDICAL_DISCLAIMER_IT}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  text: {
    fontSize: 11,
    lineHeight: 16,
  },
});
