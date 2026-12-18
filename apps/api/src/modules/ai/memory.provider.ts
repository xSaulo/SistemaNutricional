import type { AiCompletion, AiCompletionRequest, AiProvider } from './ai-provider';
import { AiProviderError } from './ai-provider';

/**
 * Proveedor de pruebas: no sale a internet. Guarda los pedidos para que las
 * pruebas revisen qué datos se mandaron, y responde un texto fijo.
 */
export class MemoryAiProvider implements AiProvider {
  readonly name = 'memory';
  readonly model = 'memory-model';
  readonly requests: AiCompletionRequest[] = [];
  /** Próximo resultado forzado (para probar errores y negativas). */
  next: 'ok' | 'error' | 'refusal' = 'ok';

  async complete(request: AiCompletionRequest): Promise<AiCompletion> {
    this.requests.push(request);
    const mode = this.next;
    this.next = 'ok';
    if (mode === 'error') throw new AiProviderError('Falla de prueba.', true);
    if (mode === 'refusal') return { text: '', model: this.model, inputTokens: 10, outputTokens: 0, refused: true };
    return {
      text: '## Resumen\nEl peso bajó en el período.\n\n## Lo que va bien\n- Registró casi todos los días.\n\n## Para revisar en consulta\n- Confirmar la hidratación.',
      model: this.model,
      inputTokens: Math.ceil(request.user.length / 4),
      outputTokens: 40,
      refused: false,
    };
  }
}
