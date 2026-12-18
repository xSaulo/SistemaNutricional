import Anthropic from '@anthropic-ai/sdk';
import type { AiCompletion, AiCompletionRequest, AiProvider } from './ai-provider';
import { AiProviderError } from './ai-provider';

/**
 * Proveedor con la API de Claude. La llave sale de ANTHROPIC_API_KEY (o de las
 * credenciales que el SDK encuentre en el entorno). Pide el texto sin
 * herramientas; si el modelo declina por seguridad, el servidor lo vuelve a
 * intentar con el modelo de respaldo (fallbacks: "default").
 */
export class AnthropicProvider implements AiProvider {
  readonly name = 'anthropic';
  private readonly client = new Anthropic({ timeout: 90_000, maxRetries: 2 });

  constructor(
    readonly model: string,
    private readonly effort: 'low' | 'medium' | 'high',
  ) {}

  async complete(request: AiCompletionRequest): Promise<AiCompletion> {
    try {
      const response = await this.client.beta.messages.create({
        model: this.model,
        max_tokens: request.maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: this.effort },
        system: request.system,
        messages: [{ role: 'user', content: request.user }],
      });
      const text = response.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      return {
        text: response.stop_reason === 'refusal' ? '' : text,
        model: response.model,
        inputTokens: response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0),
        outputTokens: response.usage.output_tokens,
        refused: response.stop_reason === 'refusal',
      };
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
        throw new AiProviderError('La llave del proveedor de IA no es válida.', false);
      }
      if (error instanceof Anthropic.RateLimitError) throw new AiProviderError('El proveedor de IA está limitando los pedidos.', true);
      if (error instanceof Anthropic.BadRequestError) throw new AiProviderError(`El proveedor rechazó el pedido (${error.status}).`, false);
      if (error instanceof Anthropic.APIError) throw new AiProviderError(`El proveedor de IA respondió con un error (${error.status ?? 'sin código'}).`, true);
      throw new AiProviderError('No se pudo contactar al proveedor de IA.', true);
    }
  }
}
