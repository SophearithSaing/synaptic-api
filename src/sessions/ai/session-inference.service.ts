import {
  BadGatewayException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import Together from 'together-ai';
import type { CompletionCreateParams } from 'together-ai/resources/chat.mjs';
import { ChatGptAccessService } from '../../chatgpt/chatgpt-access.service';
import { AiModel } from './sessions-ai.enum';

interface SessionPrompt {
  instructions: string;
  input: string;
  format: CompletionCreateParams.JsonSchema;
  temperature: number;
}

export interface InferenceTestResult {
  provider: 'chatgpt' | 'together';
  model: string;
  thinkingEffort: 'provider-default';
  reply: string;
}

@Injectable()
export class SessionInferenceService {
  private readonly together: Together | null;
  private readonly togetherModel: string;

  constructor(
    config: ConfigService,
    private readonly access: ChatGptAccessService,
  ) {
    const apiKey = config.get<string>('TOGETHER_API_KEY');
    this.together = apiKey ? new Together({ apiKey }) : null;
    this.togetherModel = config.get<string>('AI_MODEL') ?? AiModel.GptOss120B;
  }

  /**
   * Tests the same provider route used by learning sessions.
   *
   * @param studentId Authenticated student ID.
   * @returns Verified routing metadata and the model's diagnostic reply.
   */
  async test(studentId: string): Promise<InferenceTestResult> {
    const result = await this.complete(studentId, {
      instructions:
        'Answer briefly. Do not invent runtime details you cannot observe.',
      input:
        'State your provider, model and thinking effort if known. Otherwise say unknown.',
      temperature: 0,
      format: {
        type: 'json_schema',
        json_schema: {
          name: 'inference_test',
          strict: true,
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: { reply: { type: 'string' } },
            required: ['reply'],
          },
        },
      },
    });
    return {
      provider: result.provider,
      model: result.model,
      thinkingEffort: 'provider-default',
      reply: result.text,
    };
  }

  /**
   * Runs a session prompt with the authenticated student's provider.
   *
   * @param studentId Authenticated student ID.
   * @param prompt Session task and response schema.
   * @returns Completion text and the model used for logging.
   */
  async complete(
    studentId: string,
    prompt: SessionPrompt,
  ): Promise<{
    text: string;
    model: string;
    provider: 'chatgpt' | 'together';
  }> {
    const link = await this.access.resolve(studentId);
    if (link) {
      const text = await this.requestChatGpt(
        link.accessToken,
        link.model,
        prompt,
      );
      return { text, model: link.model, provider: 'chatgpt' };
    }
    if (!this.together)
      throw new ServiceUnavailableException('AI is not configured');
    const completion = await this.together.chat.completions.create({
      model: this.togetherModel,
      response_format: prompt.format,
      temperature: prompt.temperature,
      messages: [
        { role: 'system', content: prompt.instructions },
        { role: 'user', content: prompt.input },
      ],
    });
    const text = completion.choices[0]?.message?.content;
    if (typeof text !== 'string')
      throw new ServiceUnavailableException('AI response was empty');
    return { text, model: this.togetherModel, provider: 'together' };
  }

  /**
   * Reads a ChatGPT response through its terminal event.
   *
   * @param token Account-scoped access token.
   * @param model Assigned model slug.
   * @param prompt Session task and response schema.
   * @returns Text from the completed response.
   */
  private async requestChatGpt(
    token: string,
    model: string,
    prompt: SessionPrompt,
  ): Promise<string> {
    const client = new OpenAI({
      apiKey: token,
      baseURL: 'https://api.openai.com/v1',
      maxRetries: 0,
      timeout: 90000,
    });
    try {
      const events = await client.responses.create({
        model,
        instructions: prompt.instructions,
        input: [{ role: 'user', content: prompt.input }],
        text: {
          format: {
            type: 'json_schema',
            name: prompt.format.json_schema.name,
            schema: prompt.format.json_schema.schema ?? {},
            strict: false,
          },
        },
        store: false,
        stream: true,
      });
      for await (const event of events) {
        if (event.type === 'response.completed') {
          const text = event.response.output
            .flatMap((item) =>
              item.type === 'message'
                ? item.content.flatMap((part) =>
                    part.type === 'output_text' ? [part.text] : [],
                  )
                : [],
            )
            .join('');
          if (text) return text;
        }
      }
    } catch (error) {
      if (error instanceof OpenAI.APIError && error.status === 401)
        throw new ConflictException('Reconnect your ChatGPT account');
      if (error instanceof OpenAI.APIError && error.status === 404)
        throw new ConflictException(
          'Model unavailable; reconnect your ChatGPT account',
        );
    }
    throw new BadGatewayException(
      'ChatGPT did not complete the request; check model access and plan limits',
    );
  }
}
