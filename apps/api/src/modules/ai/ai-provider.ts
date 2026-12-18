/** Pedido de texto a la IA: instrucciones fijas más los datos del cliente. */
export interface AiCompletionRequest {
  system: string;
  user: string;
  maxTokens: number;
}

export interface AiCompletion {
  /** Texto devuelto; vacío si el modelo declinó. */
  text: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  /** El modelo se negó a responder (stop_reason refusal). */
  refused: boolean;
}

/** Falla del proveedor (red, límite, llave inválida). El mensaje no lleva datos del cliente. */
export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  complete(request: AiCompletionRequest): Promise<AiCompletion>;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');
