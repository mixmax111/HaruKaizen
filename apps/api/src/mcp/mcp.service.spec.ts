import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { TokensService } from './tokens.service.js';
import { McpService } from './mcp.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('TokensService & Read-Only McpService', () => {
  let tokensService: TokensService;
  let mcpService: McpService;
  let tokenRows: Array<Record<string, any>>;

  beforeEach(() => {
    tokenRows = [];
    const mockPrisma = {
      personalApiToken: {
        findMany: vi.fn(async ({ where }: any) =>
          tokenRows.filter((r) => r.userId === where.userId),
        ),
        findUnique: vi.fn(async ({ where }: any) => {
          if (where.id) return tokenRows.find((r) => r.id === where.id) ?? null;
          if (where.tokenHash) {
            const found = tokenRows.find((r) => r.tokenHash === where.tokenHash);
            return found
              ? {
                  ...found,
                  user: { id: found.userId, email: 'u@test.local', role: 'USER', deletedAt: null },
                }
              : null;
          }
          return null;
        }),
        create: vi.fn(async ({ data }: any) => {
          const row = {
            id: `tok-${tokenRows.length + 1}`,
            ...data,
            lastUsedAt: null,
            revokedAt: null,
            createdAt: new Date(),
          };
          tokenRows.push(row);
          return row;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const row = tokenRows.find((r) => r.id === where.id);
          if (row) Object.assign(row, data);
          return row;
        }),
      },
      user: {
        findUnique: vi.fn(async () => ({
          id: 'u1',
          heightCm: 178,
          sex: 'M',
          lifestyleMultiplier: 1.55,
          passwordHash: 'SHOULD_NOT_LEAK',
          userSettings: { experienceMode: 'ADVANCED', goalType: 'CUT', targetCalories: 2200 },
        })),
      },
      measurement: { findMany: vi.fn(async () => [{ weightKg: 78.5, bodyFatPercentage: 14, recordedAt: new Date(), source: 'MANUAL' }]) },
      nutritionLog: { findMany: vi.fn(async () => []) },
      hydrationLog: { findMany: vi.fn(async () => []) },
      workoutLog: { findMany: vi.fn(async () => []) },
      dailyBiometric: {
        findMany: vi.fn(async () => [
          {
            dateKey: '2026-12-26',
            source: 'GARMIN_WEBHOOK',
            steps: 9100,
            sleepMinutes: 440,
            restingHeartRateBpm: 53,
            hrvMs: 65,
            hrvType: 'RMSSD',
            weightKg: 78.5,
            activeCaloriesKcal: 510,
          },
        ]),
      },
      aiInsightReport: { findMany: vi.fn(async () => []) },
    };

    tokensService = new TokensService(mockPrisma as unknown as PrismaService);
    mcpService = new McpService(mockPrisma as unknown as PrismaService);
  });

  it('creates hashed hk_pat_* token, enforces ownership on revoke, and blocks revoked tokens', async () => {
    const created = await tokensService.createToken('u1', {
      name: 'Claude Desktop',
      scopes: ['mcp:read'],
      expiresInDays: 30,
    });
    expect(created.token.startsWith('hk_pat_')).toBe(true);
    expect(tokenRows[0].tokenHash).not.toBe(created.token);

    const auth = await tokensService.authenticateToken(created.token);
    expect(auth.userId).toBe('u1');

    await expect(tokensService.revokeToken('u2', created.id)).rejects.toThrow(ForbiddenException);

    await tokensService.revokeToken('u1', created.id);
    await expect(tokensService.authenticateToken(created.token)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('handles JSON-RPC initialize, tools/list, sanitized read-only tools/call, and rejects mutating methods', async () => {
    const init = await mcpService.handleJsonRpc('u1', ['mcp:read'], {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
    });
    expect((init as any).result.protocolVersion).toBe('2025-03-26');

    const toolsRes = await mcpService.handleJsonRpc('u1', ['mcp:read'], {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    expect((toolsRes as any).result.tools).toHaveLength(5);

    const callRes = await mcpService.handleJsonRpc('u1', ['mcp:read'], {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_wellness_summary', arguments: { days: 7 } },
    });
    const text = (callRes as any).result.content[0].text as string;
    expect(text).not.toContain('SHOULD_NOT_LEAK');
    expect(text).toContain('Solo informativo');

    const mutating = await mcpService.handleJsonRpc('u1', ['mcp:read'], {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/delete_account',
    });
    expect((mutating as any).error.code).toBe(-32601);
  });
});
