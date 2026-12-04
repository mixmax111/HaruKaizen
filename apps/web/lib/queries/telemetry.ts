import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../api';
import { useAuth } from '../auth-context';

export interface NutritionSummary {
  date?: string;
  consumed?: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber?: number | null;
    isFiberIncomplete?: boolean;
    fiberDisplay?: string;
    totalEntries?: number;
  };
  burnedCalories?: number;
  targets?: {
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    fiberG?: number | null;
    targetMode?: string;
    goalType?: string;
  };
  totalCalories?: number;
  calorieTarget?: number;
  totalProtein?: number;
  proteinTarget?: number;
  totalCarbs?: number;
  carbsTarget?: number;
  totalFat?: number;
  fatTarget?: number;
}

export interface BodyMeasurement {
  id: string;
  weightKg: number;
  recordedAt: string;
  createdAt?: string;
  date?: string;
  bodyFatPercentage?: number | null;
}

export interface WorkoutLogExerciseItem {
  id: string;
  exerciseId?: string | null;
  exerciseNameSnapshot?: string;
  notes?: string | null;
  isSkipped?: boolean;
  logSets?: Array<{
    id: string;
    setType?: string;
    weightKg?: number;
    repsCompleted?: number;
    rpe?: number | null;
  }>;
}

export interface WorkoutLogSession {
  id: string;
  dayNameSnapshot?: string;
  name?: string;
  isPR?: boolean;
  durationMinutes?: number | null;
  caloriesBurned?: number | null;
  totalSets?: number;
  topSetDescription?: string;
  notes?: string | null;
  completedAt?: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt?: string;
  logExercises?: WorkoutLogExerciseItem[];
}

export interface AiInsight {
  id: string;
  timeframeCode?: string;
  dateStart?: string;
  dateEnd?: string;
  reportType?: string;
  coachMessage?: string;
  actionItems?: string[];
  title?: string;
  message?: string;
  summary?: string;
  prescription?: string;
  score?: number;
  category?: string;
  actionableRecommendation?: string;
  createdAt?: string;
}

export function useTelemetryNutrition(date?: string) {
  const queryDate = date || new Date().toISOString().split('T')[0];
  const { user } = useAuth();
  return useQuery<NutritionSummary>({
    queryKey: ['telemetry', 'nutrition', queryDate],
    queryFn: async () => {
      const res = await apiClient.get(`/nutrition/summary`, {
        params: { date: queryDate },
      });
      return res.data?.data || res.data;
    },
    enabled: Boolean(user),
    staleTime: 60 * 1000,
  });
}

export function useTelemetryMeasurements() {
  const { user } = useAuth();
  return useQuery<BodyMeasurement[]>({
    queryKey: ['telemetry', 'measurements'],
    queryFn: async () => {
      const res = await apiClient.get('/measurements');
      return res.data?.data || res.data || [];
    },
    enabled: Boolean(user),
    staleTime: 60 * 1000,
  });
}

export function useTelemetryWorkouts() {
  const { user } = useAuth();
  return useQuery<WorkoutLogSession[]>({
    queryKey: ['telemetry', 'workouts'],
    queryFn: async () => {
      const res = await apiClient.get('/workout/logs');
      return res.data?.data || res.data || [];
    },
    enabled: Boolean(user),
    staleTime: 60 * 1000,
  });
}

export function useTelemetryAiInsights() {
  const { user } = useAuth();
  return useQuery<AiInsight[]>({
    queryKey: ['telemetry', 'ai-insights'],
    queryFn: async () => {
      const res = await apiClient.get('/ai/insights');
      return res.data?.data || res.data || [];
    },
    enabled: Boolean(user),
    staleTime: 60 * 1000,
  });
}
