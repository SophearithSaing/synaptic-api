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
   * Runs a session prompt with the authenticated student's provider.
   *
   * @param studentId Authenticated student ID.
   * @param prompt Session task and response schema.
   * @returns Completion text and the model used for logging.
   */
  async complete(
    studentId: string,
    prompt: SessionPrompt,
  ): Promise<{ text: string; model: string }> {
    const link = await this.access.resolve(studentId);
    if (link) {
      if (!link.model)
        throw new ConflictException('Choose a ChatGPT model first');
      const text = await this.requestChatGpt(
        link.accessToken,
        link.model,
        prompt,
      );
      return { text, model: link.model };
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
    return { text, model: this.togetherModel };
  }

  /**
   * Reads a ChatGPT response through its terminal event.
   *
   * @param token Account-scoped access token.
   * @param model User-selected model slug.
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
        throw new ConflictException('Choose another available ChatGPT model');
    }
    throw new BadGatewayException(
      'ChatGPT did not complete the request; check model access and plan limits',
    );
  }
}
