import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { LlmProvider } from '@harukaizen/shared';
import { BadRequestException } from '@nestjs/common';

export interface ProviderConfig {
  provider: string;
  apiKey?: string | null;
  modelName?: string | null;
  customBaseUrl?: string | null;
}

export class ProviderFactory {
  private static validateCustomBaseUrl(rawUrl: string): string {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      throw new BadRequestException('URL del provider locale non valido.');
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestException('URL del provider locale deve usare protocollo http o https.');
    }

    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const isBlockedHost =
      hostname === '0.0.0.0' ||
      hostname === '::' ||
      hostname === '::0' ||
      hostname === 'metadata' ||
      hostname === 'instance-data' ||
      hostname === 'metadata.google.internal' ||
      hostname.endsWith('.metadata.google.internal') ||
      hostname.startsWith('169.254.') ||
      /^fe[89ab][0-9a-f]:/i.test(hostname) ||
      /^fd00:ec2::254$/i.test(hostname) ||
      /^::ffff:(?:169\.254\.|0\.0\.0\.0)/i.test(hostname);

    if (isBlockedHost) {
      throw new BadRequestException('URL del provider locale non consentito per motivi di sicurezza.');
    }

    return parsed.toString().replace(/\/+$/, '');
  }

  static getModel(config: ProviderConfig) {
    const { provider, apiKey, modelName, customBaseUrl } = config;

    switch (provider) {
      case LlmProvider.GEMINI:
      case 'gemini': {
        if (!apiKey) {
          throw new BadRequestException('API Key Google Gemini mancante o non valida.');
        }
        const google = createGoogleGenerativeAI({ apiKey });
        return google(modelName || 'gemini-2.5-flash');
      }

      case LlmProvider.ANTHROPIC:
      case 'anthropic': {
        if (!apiKey) {
          throw new BadRequestException('API Key Anthropic mancante o non valida.');
        }
        const anthropic = createAnthropic({ apiKey });
        return anthropic(modelName || 'claude-3-5-sonnet-20241022');
      }

      case LlmProvider.OPENROUTER:
      case 'openrouter': {
        if (!apiKey) {
          throw new BadRequestException('API Key OpenRouter mancante o non valida.');
        }
        const openrouter = createOpenAI({
          apiKey,
          baseURL: 'https://openrouter.ai/api/v1',
        });
        return openrouter(modelName || 'google/gemini-2.5-flash');
      }

      case LlmProvider.LOCAL_CUSTOM:
      case 'local_custom': {
        // I provider locali (Ollama, LM Studio, vLLM) non richiedono necessariamente una chiave API
        const safeBaseUrl = customBaseUrl
          ? this.validateCustomBaseUrl(customBaseUrl)
          : 'http://localhost:11434/v1';

        const local = createOpenAI({
          apiKey: apiKey || 'local-no-key-required',
          baseURL: safeBaseUrl,
        });
        return local(modelName || 'llama3');
      }

      case LlmProvider.OPENAI:
      case 'openai': {
        if (!apiKey) {
          throw new BadRequestException('API Key OpenAI mancante o non valida.');
        }
        const openai = createOpenAI({ apiKey });
        return openai(modelName || 'gpt-4o');
      }

      default:
        throw new BadRequestException(`Provider LLM non supportato: ${provider}`);
    }
  }
}
