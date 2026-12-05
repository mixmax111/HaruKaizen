import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { hapticFeedback } from '../utils/haptics';
import { ThemeColors, useThemeColors } from '../stores/themeStore';

interface FloatingRestPillProps {
  isRunning: boolean;
  formattedTime: string;
  progress: number;
  onAddSeconds: (seconds: number) => void;
  onSubtractSeconds: (seconds: number) => void;
  onCancel: () => void;
}

function ClockIcon({ color, size = 16 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth={1.85} />
      <Path
        d="M12 7.8V12L14.8 13.8"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export const FloatingRestPill: React.FC<FloatingRestPillProps> = ({
  isRunning,
  formattedTime,
  progress,
  onAddSeconds,
  onSubtractSeconds,
  onCancel,
}) => {
  const colors = useThemeColors();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  if (!isRunning) return null;

  return (
    <>
      {/* Pillola fluttuante ancorata in basso sopra la Tab Bar */}
      <View style={styles.pillContainer} pointerEvents="box-none">
        <TouchableOpacity
          style={styles.pillTouch}
          activeOpacity={0.85}
          onPress={() => {
            hapticFeedback.light();
            setIsMenuOpen(true);
          }}
        >
          {/* Barra di progresso interna */}
          <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />

          <View style={styles.pillContent}>
            <View style={styles.pillLeft}>
              <View style={styles.pulseDot} />
              <Text style={styles.pillLabel}>Recupero</Text>
            </View>
            <Text style={styles.pillTime}>{formattedTime}</Text>
            <Text style={styles.tapHint}>Opzioni</Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Menu rapido di controllo recupero */}
      <Modal visible={isMenuOpen} transparent animationType="fade">
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setIsMenuOpen(false)}
        >
          <View style={styles.menuCard}>
            <View style={styles.menuTitleRow}>
              <ClockIcon color={colors.primary} size={18} />
              <Text style={styles.menuTitle}>Controllo recupero · {formattedTime}</Text>
            </View>

            <View style={styles.menuButtonsRow}>
              <TouchableOpacity
                style={styles.menuBtn}
                onPress={() => {
                  hapticFeedback.light();
                  onAddSeconds(30);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.menuBtnText}>+30s</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuBtn}
                onPress={() => {
                  hapticFeedback.light();
                  onSubtractSeconds(10);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.menuBtnText}>-10s</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.menuBtn, styles.menuBtnSkip]}
                onPress={() => {
                  hapticFeedback.medium();
                  onCancel();
                  setIsMenuOpen(false);
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.menuBtnSkipText}>Salta</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.closeMenuBtn}
              onPress={() => setIsMenuOpen(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.closeMenuText}>Chiudi</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
};

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    pillContainer: {
      position: 'absolute',
      bottom: 24,
      left: 20,
      right: 20,
      alignItems: 'center',
      zIndex: 999,
    },
    pillTouch: {
      backgroundColor: colors.card,
      borderRadius: 999,
      paddingVertical: 11,
      paddingHorizontal: 20,
      borderWidth: 1.5,
      borderColor: colors.cardBorderGlow,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: colors.isDark ? 0.35 : 0.9,
      shadowRadius: 12,
      elevation: 6,
      overflow: 'hidden',
      position: 'relative',
      width: '100%',
      maxWidth: 340,
    },
    progressFill: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      backgroundColor: colors.primarySoft,
      borderRadius: 999,
    },
    pillContent: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    pillLeft: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    pulseDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
      marginRight: 8,
    },
    pillLabel: {
      color: colors.primary,
      fontWeight: '600',
      fontSize: 13,
    },
    pillTime: {
      color: colors.text,
      fontWeight: '700',
      fontSize: 19,
      marginHorizontal: 10,
      fontVariant: ['tabular-nums'],
    },
    tapHint: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '500',
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(15, 20, 18, 0.55)',
      justifyContent: 'flex-end',
      paddingBottom: 40,
      paddingHorizontal: 20,
    },
    menuCard: {
      backgroundColor: colors.card,
      borderRadius: 24,
      padding: 20,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: colors.isDark ? 0.4 : 0.9,
      shadowRadius: 16,
      elevation: 8,
    },
    menuTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginBottom: 16,
    },
    menuTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    menuButtonsRow: {
      flexDirection: 'row',
      gap: 10,
      marginBottom: 14,
    },
    menuBtn: {
      flex: 1,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingVertical: 12,
      borderRadius: 16,
      alignItems: 'center',
    },
    menuBtnText: {
      color: colors.text,
      fontWeight: '700',
      fontSize: 14,
      fontVariant: ['tabular-nums'],
    },
    menuBtnSkip: {
      backgroundColor: colors.dangerSoft,
      borderColor: colors.danger,
    },
    menuBtnSkipText: {
      color: colors.danger,
      fontWeight: '700',
      fontSize: 14,
    },
    closeMenuBtn: {
      alignItems: 'center',
      paddingVertical: 10,
      backgroundColor: colors.surface,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    closeMenuText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
    },
  });

