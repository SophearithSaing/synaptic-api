import { BadGatewayException, ConflictException } from '@nestjs/common';
import { z } from 'zod';

const catalog = z.object({
  models: z.array(z.object({ slug: z.string(), visibility: z.string() })),
});

/**
 * Uses the first visible model in the account's catalog order.
 *
 * @param accessToken Bearer token for the linked ChatGPT account.
 * @returns The model slug for inference.
 */
export async function getDefaultModel(accessToken: string): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/models', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new BadGatewayException('ChatGPT model catalog unavailable');
  }
  const data = catalog.safeParse(await response.json());
  if (!data.success) {
    throw new BadGatewayException('Unexpected ChatGPT model catalog');
  }
  const model = data.data.models.find(
    (item) => item.visibility === 'list' && item.slug,
  );
  if (!model) throw new ConflictException('No ChatGPT model is available');
  return model.slug;
}
