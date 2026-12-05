import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import Svg, { Path, Rect } from 'react-native-svg';
import { apiClient } from '../src/services/api';
import { ThemeColors, useThemeColors } from '../src/stores/themeStore';
import { useExperienceModeStore } from '../src/stores/experienceModeStore';
import { hapticFeedback } from '../src/utils/haptics';
import {
  DumbbellIcon,
  LeafIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from '../src/components/ZenIcons';

interface InsightReportItem {
  id: string;
  timeframeCode: string;
  dateStart?: string;
  dateEnd?: string;
  reportType: string;
  coachMessage: string;
  actionItems: string[];
  createdAt: string;
}

interface WorkoutDraft {
  id: string;
  name: string;
  aiReasoning?: string | null;
  clinicalWarning?: string | null;
  createdAt: string;
  workoutDays: {
    id: string;
    name: string;
    orderIndex: number;
    exercises: {
      id: string;
      sets: number;
      repsTarget: string;
      weightTarget?: string | null;
      restSeconds: number;
      exercise: { name: string; category: string };
    }[];
  }[];
}

interface DietDraft {
  id: string;
  name: string;
  aiReasoning?: string | null;
  clinicalWarning?: string | null;
  createdAt: string;
  dietDays: {
    id: string;
    name: string;
    dietDayItems: {
      id: string;
      mealType: string;
      quantityG: number;
      scheduledTime?: string | null;
      foodItem: {
        name: string;
        calories100g: number;
        protein100g: number;
        carbs100g: number;
        fat100g: number;
      };
    }[];
  }[];
}

const REPORT_TYPE_LABELS: Record<string, string> = {
  ON_DEMAND: 'Su richiesta',
  WEEKLY: 'Settimanale',
  MONTHLY: 'Mensile',
};

function CheckIcon({ checked, color, size = 16 }: { checked: boolean; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x="3.5"
        y="3.5"
        width="17"
        height="17"
        rx="5"
        stroke={color}
        strokeWidth={1.85}
        fill={checked ? color : 'transparent'}
      />
      {checked ? (
        <Path
          d="M8 12.2L10.8 15L16.2 9.2"
          stroke="#FFFFFF"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : null}
    </Svg>
  );
}

function extractApiErrorMessage(err: any, fallback: string): string {
  const raw = err?.response?.data?.error?.message || err?.response?.data?.message || err?.message;
  if (Array.isArray(raw)) return raw.join(', ');
  if (typeof raw === 'string' && raw.trim() !== '') return raw;
  return fallback;
}

export default function InsightsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const isAdvanced = useExperienceModeStore((state) => state.isAdvanced);
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [reports, setReports] = useState<InsightReportItem[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [completedTasks, setCompletedTasks] = useState<Record<string, boolean>>({});
  const [includeProgressPhotos, setIncludeProgressPhotos] = useState(false);

  const [workoutDrafts, setWorkoutDrafts] = useState<WorkoutDraft[]>([]);
  const [dietDrafts, setDietDrafts] = useState<DietDraft[]>([]);
  const [draftTab, setDraftTab] = useState<'workout' | 'diet'>('workout');

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);

  const [hasConfiguredAiKey, setHasConfiguredAiKey] = useState<boolean | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [isMissingByokKey, setIsMissingByokKey] = useState(false);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const loadInsightsData = useCallback(async (isPullRefresh = false) => {
    if (isPullRefresh) {
      setIsRefreshing(true);
    }

    try {
      const [reportsRes, draftsRes, settingsRes] = await Promise.all([
        apiClient.get('/ai/insights').catch(() => ({ data: { data: [] } })),
        apiClient.get('/ai/sandbox-drafts').catch(() => ({ data: { data: {} } })),
        apiClient.get('/settings').catch(() => ({ data: null })),
      ]);

      const reportList = reportsRes.data?.data ?? reportsRes.data ?? [];
      if (Array.isArray(reportList)) {
        setReports(reportList);
        setSelectedReportId((prev) =>
          prev && reportList.some((r: any) => r.id === prev)
            ? prev
            : reportList[0]?.id || null
        );
      }

      const draftsPayload = draftsRes.data?.data ?? draftsRes.data ?? {};
      setWorkoutDrafts(Array.isArray(draftsPayload.workoutDrafts) ? draftsPayload.workoutDrafts : []);
      setDietDrafts(Array.isArray(draftsPayload.dietDrafts) ? draftsPayload.dietDrafts : []);

      const settingsPayload = settingsRes.data?.data ?? settingsRes.data;
      if (settingsPayload) {
        const ready =
          Boolean(settingsPayload.hasApiKey) ||
          settingsPayload.preferredLlmProvider === 'local_custom';
        setHasConfiguredAiKey(ready);
        if (ready) {
          setIsMissingByokKey(false);
        }
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        void loadInsightsData(false);
      }
    });
    return () => {
      active = false;
    };
  }, [loadInsightsData]);

  const activeReport = useMemo(() => {
    if (reports.length === 0) return null;
    return reports.find((r) => r.id === selectedReportId) || reports[0];
  }, [reports, selectedReportId]);

  const handleGenerateAnalysis = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setIsMissingByokKey(false);
    await hapticFeedback.medium();

    try {
      const res = await apiClient.post('/ai/insights/generate', {
        includeProgressPhotos: isAdvanced ? includeProgressPhotos : false,
      });
      const generated = res.data?.data ?? res.data;
      await loadInsightsData(true);
      if (generated?.reportId) {
        setSelectedReportId(generated.reportId);
      }
      setFeedbackSuccess('Nuova analisi del Coach AI completata.');
      await hapticFeedback.success();
    } catch (err: any) {
      const msg = extractApiErrorMessage(
        err,
        'Impossibile generare una nuova analisi in questo momento.'
      );
      const status = err?.response?.status;
      const keyMissing =
        status === 400 &&
        (msg.toLowerCase().includes('api key') ||
          msg.toLowerCase().includes('chiave') ||
          msg.toLowerCase().includes('configurata'));
      setIsMissingByokKey(keyMissing);
      setFeedbackError(msg);
      await hapticFeedback.warning();
    } finally {
      setIsGenerating(false);
    }
  };

  const handlePromoteWorkout = (draft: WorkoutDraft) => {
    Alert.alert(
      'Attiva piano di allenamento',
      `Vuoi attivare "${draft.name}" come tua scheda di allenamento attiva?`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Attiva piano',
          onPress: async () => {
            setPromotingId(draft.id);
            setFeedbackError(null);
            setFeedbackSuccess(null);
            await hapticFeedback.medium();
            try {
              await apiClient.patch(`/ai/workout-plans/${draft.id}/promote`);
              await loadInsightsData(true);
              setFeedbackSuccess(`Piano "${draft.name}" attivato come scheda operativa.`);
              await hapticFeedback.success();
            } catch (err: any) {
              const msg = extractApiErrorMessage(err, 'Errore durante attivazione scheda.');
              setFeedbackError(msg);
              Alert.alert('Attivazione non riuscita', msg);
            } finally {
              setPromotingId(null);
            }
          },
        },
      ]
    );
  };

  const handlePromoteDiet = (draft: DietDraft) => {
    Alert.alert(
      'Attiva piano alimentare',
      `Vuoi attivare "${draft.name}" come tuo piano nutrizionale attivo?`,
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Attiva piano',
          onPress: async () => {
            setPromotingId(draft.id);
            setFeedbackError(null);
            setFeedbackSuccess(null);
            await hapticFeedback.medium();
            try {
              await apiClient.patch(`/ai/diet-plans/${draft.id}/promote`);
              await loadInsightsData(true);
              setFeedbackSuccess(`Piano alimentare "${draft.name}" attivato.`);
              await hapticFeedback.success();
            } catch (err: any) {
              const msg = extractApiErrorMessage(err, 'Errore durante attivazione piano alimentare.');
              setFeedbackError(msg);
              Alert.alert('Attivazione non riuscita', msg);
            } finally {
              setPromotingId(null);
            }
          },
        },
      ]
    );
  };

  const toggleActionItem = (reportId: string, idx: number) => {
    hapticFeedback.light();
    const key = `${reportId}:${idx}`;
    setCompletedTasks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (isLoading) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Caricamento Coach AI e report…</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadInsightsData(true)}
            tintColor={colors.primary}
          />
        }
      >
        {/* Hero Generator Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroHeaderRow}>
            <View style={styles.heroIconWrap}>
              <SparklesIcon size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroTitle}>Coach Kaizen AI</Text>
              <Text style={styles.heroSubtitle}>
                Analisi personalizzata su allenamenti, nutrizione, peso e documenti clinici
              </Text>
            </View>
          </View>

          {hasConfiguredAiKey === false && !isMissingByokKey ? (
            <View style={styles.noticeCard}>
              <Text style={styles.noticeText}>
                Nessuna chiave AI personale rilevata. Configura la tua API Key (Gemini, OpenAI, Anthropic, OpenRouter o Ollama locale) nel Profilo prima di generare analisi.
              </Text>
              <TouchableOpacity
                style={styles.noticeLinkBtn}
                onPress={() => router.push('/(tabs)/profile' as any)}
                activeOpacity={0.8}
              >
                <Text style={styles.noticeLinkText}>Configura nel Profilo →</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {isAdvanced && (
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={styles.switchTitle}>Includi foto progressi</Text>
                <Text style={styles.switchSub}>
                  Analisi visiva opzionale delle ultime foto caricate
                </Text>
              </View>
              <Switch
                value={includeProgressPhotos}
                onValueChange={(val) => {
                  hapticFeedback.light();
                  setIncludeProgressPhotos(val);
                }}
                trackColor={{ false: colors.cardContainer, true: colors.primarySoft }}
                thumbColor={includeProgressPhotos ? colors.primary : colors.textDim}
              />
            </View>
          )}

          <TouchableOpacity
            style={[styles.btnGenerate, isGenerating && styles.btnDisabled]}
            onPress={handleGenerateAnalysis}
            disabled={isGenerating}
            activeOpacity={0.85}
          >
            {isGenerating ? (
              <>
                <ActivityIndicator size="small" color={colors.onPrimary} />
                <Text style={styles.btnGenerateText}>Analisi in corso…</Text>
              </>
            ) : (
              <>
                <SparklesIcon size={17} color={colors.onPrimary} />
                <Text style={styles.btnGenerateText}>Genera nuova analisi</Text>
              </>
            )}
          </TouchableOpacity>

          {feedbackSuccess ? (
            <View style={styles.successBanner}>
              <Text style={styles.successBannerText}>{feedbackSuccess}</Text>
            </View>
          ) : null}

          {feedbackError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{feedbackError}</Text>
              {isMissingByokKey ? (
                <TouchableOpacity
                  style={styles.errorActionBtn}
                  onPress={() => router.push('/(tabs)/profile' as any)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.errorActionText}>Vai alle impostazioni AI nel Profilo</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Report Precedenti */}
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionHeader}>Analisi e report</Text>

          {reports.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>
                Nessun report disponibile finora. Premi &quot;Genera nuova analisi&quot; per ricevere il primo feedback del Coach.
              </Text>
            </View>
          ) : (
            <>
              {reports.length > 1 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.reportTabsScroll}
                >
                  {reports.map((rep) => {
                    const selected = activeReport?.id === rep.id;
                    return (
                      <TouchableOpacity
                        key={rep.id}
                        style={[styles.reportChip, selected && styles.reportChipActive]}
                        onPress={() => {
                          hapticFeedback.light();
                          setSelectedReportId(rep.id);
                        }}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.reportChipTitle,
                            selected && styles.reportChipTitleActive,
                          ]}
                        >
                          {REPORT_TYPE_LABELS[rep.reportType] || rep.reportType}
                        </Text>
                        <Text style={styles.reportChipDate}>
                          {new Date(rep.createdAt).toLocaleDateString('it-IT')}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              {activeReport ? (
                <View style={styles.reportCard}>
                  <View style={styles.reportMetaRow}>
                    <View style={styles.reportTypeBadge}>
                      <Text style={styles.reportTypeText}>
                        {REPORT_TYPE_LABELS[activeReport.reportType] || activeReport.reportType}
                      </Text>
                    </View>
                    <Text style={styles.reportDateText}>
                      {new Date(activeReport.createdAt).toLocaleDateString('it-IT')} ·{' '}
                      {activeReport.timeframeCode}
                    </Text>
                  </View>

                  {Array.isArray(activeReport.actionItems) && activeReport.actionItems.length > 0 ? (
                    <View style={styles.actionItemsWrap}>
                      <Text style={styles.actionItemsTitle}>Azioni della settimana</Text>
                      {activeReport.actionItems.map((item, idx) => {
                        const checked = Boolean(completedTasks[`${activeReport.id}:${idx}`]);
                        return (
                          <TouchableOpacity
                            key={`${activeReport.id}-act-${idx}`}
                            style={[
                              styles.actionItemRow,
                              checked && styles.actionItemRowChecked,
                            ]}
                            onPress={() => toggleActionItem(activeReport.id, idx)}
                            activeOpacity={0.8}
                          >
                            <CheckIcon
                              checked={checked}
                              color={checked ? colors.primary : colors.outline}
                              size={17}
                            />
                            <Text
                              style={[
                                styles.actionItemText,
                                checked && styles.actionItemTextChecked,
                              ]}
                            >
                              {item}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ) : null}

                  <Text style={styles.coachMessageTitle}>Considerazioni del Coach</Text>
                  <Text style={styles.coachMessageBody}>{activeReport.coachMessage}</Text>
                </View>
              ) : null}
            </>
          )}
        </View>

        {/* Bozze piani AI */}
        {isAdvanced && (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionHeader}>Bozze piani AI</Text>
            <Text style={styles.sectionSub}>
              Le proposte AI restano isolate in bozza finché non scegli di attivarle
            </Text>

            <View style={styles.draftSegmentWrap}>
              <TouchableOpacity
                style={[
                  styles.draftSegmentBtn,
                  draftTab === 'workout' && styles.draftSegmentBtnActive,
                ]}
                onPress={() => {
                  hapticFeedback.light();
                  setDraftTab('workout');
                }}
                activeOpacity={0.85}
              >
                <DumbbellIcon
                  size={15}
                  color={draftTab === 'workout' ? colors.onPrimary : colors.textMuted}
                />
                <Text
                  style={[
                    styles.draftSegmentText,
                    draftTab === 'workout' && styles.draftSegmentTextActive,
                  ]}
                >
                  Allenamento ({workoutDrafts.length})
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.draftSegmentBtn,
                  draftTab === 'diet' && styles.draftSegmentBtnActive,
                ]}
                onPress={() => {
                  hapticFeedback.light();
                  setDraftTab('diet');
                }}
                activeOpacity={0.85}
              >
                <LeafIcon
                  size={15}
                  color={draftTab === 'diet' ? colors.onPrimary : colors.textMuted}
                />
                <Text
                  style={[
                    styles.draftSegmentText,
                    draftTab === 'diet' && styles.draftSegmentTextActive,
                  ]}
                >
                  Dieta ({dietDrafts.length})
                </Text>
              </TouchableOpacity>
            </View>

            {draftTab === 'workout' ? (
              workoutDrafts.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyText}>
                    Nessuna bozza di allenamento in attesa di attivazione.
                  </Text>
                </View>
              ) : (
                workoutDrafts.map((draft) => (
                  <View key={draft.id} style={styles.draftCard}>
                    <View style={styles.draftHeader}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text style={styles.draftTitle}>{draft.name}</Text>
                        <Text style={styles.draftDate}>
                          Creata il {new Date(draft.createdAt).toLocaleDateString('it-IT')}
                        </Text>
                      </View>
                      <View style={styles.draftBadge}>
                        <Text style={styles.draftBadgeText}>In bozza</Text>
                      </View>
                    </View>

                    {draft.clinicalWarning ? (
                      <View style={styles.warningBox}>
                        <ShieldCheckIcon size={16} color={colors.danger} />
                        <Text style={styles.warningText}>{draft.clinicalWarning}</Text>
                      </View>
                    ) : null}

                    {draft.aiReasoning ? (
                      <View style={styles.reasoningBox}>
                        <Text style={styles.reasoningLabel}>Motivazione del Coach</Text>
                        <Text style={styles.reasoningText}>{draft.aiReasoning}</Text>
                      </View>
                    ) : null}

                    <View style={styles.daysList}>
                      {draft.workoutDays?.map((day) => (
                        <View key={day.id} style={styles.dayMiniCard}>
                          <Text style={styles.dayMiniTitle}>
                            Giorno {day.orderIndex}: {day.name}
                          </Text>
                          {day.exercises?.slice(0, 5).map((ex) => (
                            <Text key={ex.id} style={styles.dayMiniLine}>
                              • {ex.exercise?.name || 'Esercizio'} · {ex.sets}×{ex.repsTarget} (
                              {ex.restSeconds}s)
                            </Text>
                          ))}
                          {(day.exercises?.length || 0) > 5 ? (
                            <Text style={styles.dayMoreText}>
                              + altri {day.exercises.length - 5} esercizi
                            </Text>
                          ) : null}
                        </View>
                      ))}
                    </View>

                    <TouchableOpacity
                      style={[styles.btnPromote, promotingId === draft.id && styles.btnDisabled]}
                      onPress={() => handlePromoteWorkout(draft)}
                      disabled={promotingId === draft.id}
                      activeOpacity={0.85}
                    >
                      {promotingId === draft.id ? (
                        <ActivityIndicator size="small" color={colors.onPrimary} />
                      ) : (
                        <Text style={styles.btnPromoteText}>Attiva piano</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                ))
              )
            ) : dietDrafts.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  Nessuna bozza nutrizionale in attesa di attivazione.
                </Text>
              </View>
            ) : (
              dietDrafts.map((draft) => (
                <View key={draft.id} style={styles.draftCard}>
                  <View style={styles.draftHeader}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={styles.draftTitle}>{draft.name}</Text>
                      <Text style={styles.draftDate}>
                        Creata il {new Date(draft.createdAt).toLocaleDateString('it-IT')}
                      </Text>
                    </View>
                    <View style={styles.draftBadge}>
                      <Text style={styles.draftBadgeText}>In bozza</Text>
                    </View>
                  </View>

                  {draft.clinicalWarning ? (
                    <View style={styles.warningBox}>
                      <ShieldCheckIcon size={16} color={colors.danger} />
                      <Text style={styles.warningText}>{draft.clinicalWarning}</Text>
                    </View>
                  ) : null}

                  {draft.aiReasoning ? (
                    <View style={styles.reasoningBox}>
                      <Text style={styles.reasoningLabel}>Strategia del Coach</Text>
                      <Text style={styles.reasoningText}>{draft.aiReasoning}</Text>
                    </View>
                  ) : null}

                  <View style={styles.daysList}>
                    {draft.dietDays?.map((day) => (
                      <View key={day.id} style={styles.dayMiniCard}>
                        <Text style={styles.dayMiniTitle}>{day.name}</Text>
                        {day.dietDayItems?.slice(0, 5).map((item) => {
                          const kcal = Math.round(
                            ((item.foodItem?.calories100g || 0) * item.quantityG) / 100
                          );
                          return (
                            <Text key={item.id} style={styles.dayMiniLine}>
                              • {item.foodItem?.name || 'Alimento'} ({item.quantityG}g · {kcal} kcal)
                            </Text>
                          );
                        })}
                        {(day.dietDayItems?.length || 0) > 5 ? (
                          <Text style={styles.dayMoreText}>
                            + altri {day.dietDayItems.length - 5} alimenti
                          </Text>
                        ) : null}
                      </View>
                    ))}
                  </View>

                  <TouchableOpacity
                    style={[styles.btnPromote, promotingId === draft.id && styles.btnDisabled]}
                    onPress={() => handlePromoteDiet(draft)}
                    disabled={promotingId === draft.id}
                    activeOpacity={0.85}
                  >
                    {promotingId === draft.id ? (
                      <ActivityIndicator size="small" color={colors.onPrimary} />
                    ) : (
                      <Text style={styles.btnPromoteText}>Attiva piano</Text>
                    )}
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    center: {
      justifyContent: 'center',
      alignItems: 'center',
      padding: 24,
    },
    loadingText: {
      color: colors.textMuted,
      fontSize: 14,
      marginTop: 12,
    },
    scrollContent: {
      padding: 18,
      paddingBottom: 40,
      gap: 20,
    },
    heroCard: {
      backgroundColor: colors.card,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 18,
      gap: 14,
      shadowColor: colors.shadow,
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: colors.isDark ? 0.25 : 0.8,
      shadowRadius: 10,
      elevation: 2,
    },
    heroHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    heroIconWrap: {
      width: 44,
      height: 44,
      borderRadius: 14,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTitle: {
      color: colors.text,
      fontSize: 19,
      fontWeight: '700',
      letterSpacing: -0.3,
    },
    heroSubtitle: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: 2,
      lineHeight: 17,
    },
    noticeCard: {
      backgroundColor: colors.secondaryContainer,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 12,
      gap: 8,
    },
    noticeText: {
      color: colors.text,
      fontSize: 12,
      lineHeight: 18,
    },
    noticeLinkBtn: {
      alignSelf: 'flex-start',
    },
    noticeLinkText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '700',
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingHorizontal: 13,
      paddingVertical: 10,
    },
    switchTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    switchSub: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 1,
    },
    btnGenerate: {
      backgroundColor: colors.primary,
      borderRadius: 16,
      paddingVertical: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    btnGenerateText: {
      color: colors.onPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    btnDisabled: {
      opacity: 0.6,
    },
    successBanner: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.cardBorderGlow,
      borderRadius: 14,
      padding: 12,
    },
    successBannerText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
    },
    errorBanner: {
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: 14,
      padding: 12,
      gap: 10,
    },
    errorBannerText: {
      color: colors.danger,
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 17,
    },
    errorActionBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    errorActionText: {
      color: colors.danger,
      fontSize: 12,
      fontWeight: '700',
    },
    sectionBlock: {
      gap: 12,
    },
    sectionHeader: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
    },
    sectionSub: {
      color: colors.textMuted,
      fontSize: 12,
      marginTop: -6,
    },
    emptyCard: {
      backgroundColor: colors.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 18,
    },
    emptyText: {
      color: colors.textMuted,
      fontSize: 13,
      textAlign: 'center',
      lineHeight: 19,
    },
    reportTabsScroll: {
      gap: 8,
      paddingVertical: 2,
    },
    reportChip: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      paddingHorizontal: 13,
      paddingVertical: 8,
    },
    reportChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    reportChipTitle: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    reportChipTitleActive: {
      color: colors.primary,
    },
    reportChipDate: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    reportCard: {
      backgroundColor: colors.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 16,
      gap: 12,
    },
    reportMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    reportTypeBadge: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    reportTypeText: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '700',
    },
    reportDateText: {
      color: colors.textDim,
      fontSize: 11,
      fontVariant: ['tabular-nums'],
    },
    actionItemsWrap: {
      gap: 8,
      marginTop: 2,
    },
    actionItemsTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
    },
    actionItemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 12,
      padding: 11,
    },
    actionItemRowChecked: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.cardBorderGlow,
    },
    actionItemText: {
      flex: 1,
      color: colors.text,
      fontSize: 12,
      lineHeight: 17,
    },
    actionItemTextChecked: {
      color: colors.primary,
      textDecorationLine: 'line-through',
    },
    coachMessageTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
      marginTop: 4,
    },
    coachMessageBody: {
      color: colors.textMuted,
      fontSize: 13,
      lineHeight: 20,
    },
    draftSegmentWrap: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 4,
      gap: 4,
    },
    draftSegmentBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 9,
      borderRadius: 999,
    },
    draftSegmentBtnActive: {
      backgroundColor: colors.primary,
    },
    draftSegmentText: {
      color: colors.textMuted,
      fontSize: 12,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    draftSegmentTextActive: {
      color: colors.onPrimary,
      fontWeight: '700',
    },
    draftCard: {
      backgroundColor: colors.card,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 16,
      gap: 12,
    },
    draftHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    draftTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    draftDate: {
      color: colors.textDim,
      fontSize: 11,
      marginTop: 3,
      fontVariant: ['tabular-nums'],
    },
    draftBadge: {
      backgroundColor: colors.sakuraSoft,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    draftBadgeText: {
      color: colors.tertiary,
      fontSize: 11,
      fontWeight: '700',
    },
    warningBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      backgroundColor: colors.dangerSoft,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: 12,
      padding: 10,
    },
    warningText: {
      flex: 1,
      color: colors.danger,
      fontSize: 12,
      lineHeight: 17,
    },
    reasoningBox: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      padding: 12,
      gap: 4,
    },
    reasoningLabel: {
      color: colors.primary,
      fontSize: 11,
      fontWeight: '700',
    },
    reasoningText: {
      color: colors.textMuted,
      fontSize: 12,
      lineHeight: 18,
    },
    daysList: {
      gap: 8,
    },
    dayMiniCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      borderRadius: 14,
      padding: 11,
      gap: 4,
    },
    dayMiniTitle: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: 2,
    },
    dayMiniLine: {
      color: colors.textMuted,
      fontSize: 11,
      lineHeight: 16,
      fontVariant: ['tabular-nums'],
    },
    dayMoreText: {
      color: colors.textDim,
      fontSize: 11,
      fontStyle: 'italic',
      marginTop: 2,
    },
    btnPromote: {
      backgroundColor: colors.primary,
      borderRadius: 14,
      paddingVertical: 12,
      alignItems: 'center',
      justifyContent: 'center',
    },
    btnPromoteText: {
      color: colors.onPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
  });
