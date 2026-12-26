import { Injectable } from '@nestjs/common';
import { WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT } from '@harukaizen/shared';
import { PrismaService } from '../prisma/prisma.service.js';

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface McpToolDescriptor {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: true; destructiveHint: false };
}

const READ_ONLY_TOOLS: readonly McpToolDescriptor[] = [
  {
    name: 'get_wellness_summary',
    description:
      'Restituisce uno snapshot aggregato read-only degli ultimi giorni (profilo sicuro, peso, nutrizione, allenamenti, biometria informativa).',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', minimum: 1, maximum: 90, default: 7 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: 'get_nutrition_summary',
    description: 'Restituisce i totali nutrizionali giornalieri (calorie, macro, fibre, idratazione) in sola lettura.',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', minimum: 1, maximum: 30, default: 7 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: 'get_workout_history',
    description: 'Restituisce la cronologia degli allenamenti completati con esercizi e serie in sola lettura.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 30, default: 10 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: 'get_biometrics_summary',
    description:
      'Restituisce i dati biometrici wearable (passi, sonno, FC riposo, HRV RMSSD/SDNN, peso, calorie attive solo informative).',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', minimum: 1, maximum: 90, default: 14 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
  {
    name: 'get_ai_insights',
    description: 'Restituisce gli ultimi report del Coach AI generati per l’utente in sola lettura.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 20, default: 5 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  },
];

const READ_ONLY_RESOURCES = [
  {
    uri: 'harukaizen://wellness/summary',
    name: 'HaruKaizen Wellness Summary',
    description: 'Riepilogo settimanale sanitizzato (zero segreti).',
    mimeType: 'application/json',
  },
  {
    uri: 'harukaizen://biometrics/latest',
    name: 'HaruKaizen Latest Biometrics',
    description: 'Dati biometrici wearable recenti (calorie attive solo informative).',
    mimeType: 'application/json',
  },
] as const;

@Injectable()
export class McpService {
  constructor(private readonly prisma: PrismaService) {}

  listTools(): readonly McpToolDescriptor[] {
    return READ_ONLY_TOOLS;
  }

  listResources() {
    return READ_ONLY_RESOURCES;
  }

  private hasScope(scopes: readonly string[], required: string): boolean {
    return scopes.includes('mcp:read') || scopes.includes(required);
  }

  private clampInt(raw: unknown, fallback: number, min: number, max: number): number {
    const num = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, Math.round(num)));
  }

  async getWellnessSummary(userId: string, days = 7) {
    const safeDays = this.clampInt(days, 7, 1, 90);
    const since = new Date(Date.now() - safeDays * 86_400_000);
    const sinceKey = since.toISOString().slice(0, 10);

    const [user, measurements, nutritionLogs, workouts, biometrics] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          heightCm: true,
          sex: true,
          lifestyleMultiplier: true,
          userSettings: {
            select: {
              experienceMode: true,
              goalType: true,
              targetMode: true,
              targetCalories: true,
              targetProteinG: true,
              targetCarbsG: true,
              targetFatG: true,
              targetWeightKg: true,
              dailyWaterTargetMl: true,
            },
          },
        },
      }),
      this.prisma.measurement.findMany({
        where: { userId, deletedAt: null },
        orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
        take: 10,
        select: { weightKg: true, bodyFatPercentage: true, recordedAt: true, source: true },
      }),
      this.prisma.nutritionLog.findMany({
        where: { userId, deletedAt: null, loggedAt: { gte: since } },
        select: { loggedAt: true, caloriesConsumed: true, proteinConsumed: true, carbsConsumed: true, fatConsumed: true },
      }),
      this.prisma.workoutLog.findMany({
        where: { userId, deletedAt: null, date: { gte: since } },
        select: { id: true, dayNameSnapshot: true, date: true, durationMinutes: true, caloriesBurned: true },
        orderBy: { date: 'desc' },
        take: 20,
      }),
      this.prisma.dailyBiometric.findMany({
        where: { userId, deletedAt: null, dateKey: { gte: sinceKey } },
        select: {
          dateKey: true,
          source: true,
          steps: true,
          sleepMinutes: true,
          restingHeartRateBpm: true,
          hrvMs: true,
          hrvType: true,
          weightKg: true,
          activeCaloriesKcal: true,
        },
        orderBy: { dateKey: 'desc' },
        take: 30,
      }),
    ]);

    const loggedDays = new Set(nutritionLogs.map((l) => l.loggedAt.toISOString().slice(0, 10))).size;
    const totalCalories = nutritionLogs.reduce((acc, l) => acc + l.caloriesConsumed, 0);

    return {
      readOnly: true,
      timeframeDays: safeDays,
      profile: user
        ? {
            id: user.id,
            heightCm: user.heightCm,
            sex: user.sex,
            lifestyleMultiplier: user.lifestyleMultiplier,
            settings: user.userSettings,
          }
        : null,
      latestWeightKg: measurements[0]?.weightKg ?? null,
      recentMeasurements: measurements.map((m) => ({
        weightKg: m.weightKg,
        bodyFatPercentage: m.bodyFatPercentage,
        recordedAt: m.recordedAt.toISOString().slice(0, 10),
        source: m.source,
      })),
      nutrition: {
        daysLogged: loggedDays,
        avgDailyCalories: loggedDays > 0 ? Math.round(totalCalories / loggedDays) : 0,
      },
      workouts: {
        sessionsCount: workouts.length,
        recentSessions: workouts.map((w) => ({
          id: w.id,
          name: w.dayNameSnapshot,
          date: w.date.toISOString().slice(0, 10),
          durationMinutes: w.durationMinutes,
          caloriesBurned: w.caloriesBurned,
        })),
      },
      biometrics: {
        recordsCount: biometrics.length,
        latest: biometrics[0] ?? null,
        activeCaloriesDisclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
        activeCaloriesIncludedInCalorieBalance: false,
      },
    };
  }

  async callTool(
    userId: string,
    scopes: readonly string[],
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean }> {
    if (name === 'get_wellness_summary') {
      if (!this.hasScope(scopes, 'profile:read')) {
        return { isError: true, content: [{ type: 'text', text: 'Scope insufficiente: richiesto mcp:read o profile:read.' }] };
      }
      const data = await this.getWellnessSummary(userId, args.days as number | undefined);
      return { content: [{ type: 'text', text: JSON.stringify(data) }] };
    }

    if (name === 'get_nutrition_summary') {
      if (!this.hasScope(scopes, 'nutrition:read')) {
        return { isError: true, content: [{ type: 'text', text: 'Scope insufficiente: richiesto mcp:read o nutrition:read.' }] };
      }
      const days = this.clampInt(args.days, 7, 1, 30);
      const since = new Date(Date.now() - days * 86_400_000);
      const [logs, hydration] = await Promise.all([
        this.prisma.nutritionLog.findMany({
          where: { userId, deletedAt: null, loggedAt: { gte: since } },
          select: {
            loggedAt: true,
            mealType: true,
            caloriesConsumed: true,
            proteinConsumed: true,
            carbsConsumed: true,
            fatConsumed: true,
            fiberConsumed: true,
          },
          orderBy: { loggedAt: 'desc' },
          take: 200,
        }),
        this.prisma.hydrationLog.findMany({
          where: { userId, deletedAt: null, loggedAt: { gte: since } },
          select: { loggedAt: true, amountMl: true },
        }),
      ]);
      const byDay = new Map<string, { calories: number; proteinG: number; carbsG: number; fatG: number; fiberG: number; waterMl: number }>();
      for (const l of logs) {
        const dk = l.loggedAt.toISOString().slice(0, 10);
        const cur = byDay.get(dk) ?? { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, waterMl: 0 };
        cur.calories += l.caloriesConsumed;
        cur.proteinG += l.proteinConsumed ?? 0;
        cur.carbsG += l.carbsConsumed ?? 0;
        cur.fatG += l.fatConsumed ?? 0;
        cur.fiberG += l.fiberConsumed ?? 0;
        byDay.set(dk, cur);
      }
      for (const h of hydration) {
        const dk = h.loggedAt.toISOString().slice(0, 10);
        const cur = byDay.get(dk) ?? { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, waterMl: 0 };
        cur.waterMl += h.amountMl;
        byDay.set(dk, cur);
      }
      const daily = [...byDay.entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([date, totals]) => ({
          date,
          calories: Math.round(totals.calories),
          proteinG: Math.round(totals.proteinG * 10) / 10,
          carbsG: Math.round(totals.carbsG * 10) / 10,
          fatG: Math.round(totals.fatG * 10) / 10,
          fiberG: Math.round(totals.fiberG * 10) / 10,
          waterMl: totals.waterMl,
        }));
      return { content: [{ type: 'text', text: JSON.stringify({ readOnly: true, days, daily }) }] };
    }

    if (name === 'get_workout_history') {
      if (!this.hasScope(scopes, 'workout:read')) {
        return { isError: true, content: [{ type: 'text', text: 'Scope insufficiente: richiesto mcp:read o workout:read.' }] };
      }
      const limit = this.clampInt(args.limit, 10, 1, 30);
      const workouts = await this.prisma.workoutLog.findMany({
        where: { userId, deletedAt: null },
        orderBy: { date: 'desc' },
        take: limit,
        select: {
          id: true,
          dayNameSnapshot: true,
          date: true,
          durationMinutes: true,
          caloriesBurned: true,
          logExercises: {
            select: {
              exerciseNameSnapshot: true,
              blockType: true,
              isSkipped: true,
              logSets: {
                select: { setType: true, weightKg: true, repsCompleted: true, rpe: true },
                orderBy: { orderIndex: 'asc' },
              },
            },
            orderBy: { orderIndex: 'asc' },
          },
        },
      });
      return { content: [{ type: 'text', text: JSON.stringify({ readOnly: true, workouts }) }] };
    }

    if (name === 'get_biometrics_summary') {
      if (!this.hasScope(scopes, 'biometrics:read')) {
        return { isError: true, content: [{ type: 'text', text: 'Scope insufficiente: richiesto mcp:read o biometrics:read.' }] };
      }
      const days = this.clampInt(args.days, 14, 1, 90);
      const sinceKey = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
      const rows = await this.prisma.dailyBiometric.findMany({
        where: { userId, deletedAt: null, dateKey: { gte: sinceKey } },
        orderBy: { dateKey: 'desc' },
        select: {
          dateKey: true,
          source: true,
          steps: true,
          sleepMinutes: true,
          restingHeartRateBpm: true,
          hrvMs: true,
          hrvType: true,
          weightKg: true,
          activeCaloriesKcal: true,
        },
      });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              readOnly: true,
              activeCaloriesIncludedInCalorieBalance: false,
              activeCaloriesDisclaimer: WEARABLE_ACTIVE_CALORIES_DISCLAIMER_IT,
              records: rows,
            }),
          },
        ],
      };
    }

    if (name === 'get_ai_insights') {
      if (!this.hasScope(scopes, 'profile:read')) {
        return { isError: true, content: [{ type: 'text', text: 'Scope insufficiente: richiesto mcp:read o profile:read.' }] };
      }
      const limit = this.clampInt(args.limit, 5, 1, 20);
      const reports = await this.prisma.aiInsightReport.findMany({
        where: { userId, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: limit,
        select: {
          id: true,
          timeframeCode: true,
          reportType: true,
          aiResponseMarkdown: true,
          createdAt: true,
        },
      });
      return { content: [{ type: 'text', text: JSON.stringify({ readOnly: true, reports }) }] };
    }

    return {
      isError: true,
      content: [{ type: 'text', text: `Tool MCP sconosciuto o non consentito (solo lettura): ${name}` }],
    };
  }

  async handleJsonRpc(userId: string, scopes: readonly string[], body: JsonRpcRequest) {
    const id = body?.id ?? null;
    const method = body?.method;
    const params = body?.params ?? {};

    if (!method || typeof method !== 'string') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Richiesta JSON-RPC non valida.' },
      };
    }

    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false },
          },
          serverInfo: {
            name: 'harukaizen-readonly-mcp',
            version: '1.0.0-rc1',
          },
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: this.listTools() } };
    }

    if (method === 'tools/call') {
      const toolName = typeof params.name === 'string' ? params.name : '';
      if (!toolName) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Parametro "name" mancante per tools/call.' },
        };
      }
      const toolArgs =
        params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};
      const toolResult = await this.callTool(userId, scopes, toolName, toolArgs);
      return { jsonrpc: '2.0', id, result: toolResult };
    }

    if (method === 'resources/list') {
      return { jsonrpc: '2.0', id, result: { resources: this.listResources() } };
    }

    if (method === 'resources/read') {
      const uri = typeof params.uri === 'string' ? params.uri : '';
      if (uri === 'harukaizen://wellness/summary') {
        const data = await this.getWellnessSummary(userId, 7);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }],
          },
        };
      }
      if (uri === 'harukaizen://biometrics/latest') {
        const res = await this.callTool(userId, scopes, 'get_biometrics_summary', { days: 7 });
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [{ uri, mimeType: 'application/json', text: res.content[0]?.text ?? '{}' }],
          },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: `Risorsa MCP non trovata: ${uri}` },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Metodo MCP non supportato (server strettamente read-only): ${method}`,
      },
    };
  }
}
